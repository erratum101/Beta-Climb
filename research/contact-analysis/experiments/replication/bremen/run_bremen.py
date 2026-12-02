"""Fetch the pinned BaVI trial members and run the worker’s ordinary visual stages on each recording."""
import argparse
import json
from pathlib import Path, PurePosixPath
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from benchmark import run_stages
from score import ROOT


def members(row):
    trial = PurePosixPath(row['member']).parent
    clip = Path('clips') / row['id']
    yield trial / 'video_synched.mp4', clip / 'video.mp4'
    yield trial.parents[1] / 'cam_in_world.json', clip / 'cam.json'
    for limb in ('left_hand', 'right_hand', 'left_foot', 'right_foot'):
        yield trial / f'art_world_{limb}.csv', clip / f'{limb}.csv'
    route = row['metadata']['TrackID'] + '.csv'
    yield PurePosixPath('BaVI_OA_Dataset/Map/routes') / route, Path('routes') / route


def fetch(manifest, data, rows):
    from remotezip import RemoteZip

    files = [(PurePosixPath('BaVI_OA_Dataset/Validset/data_set.json'), Path('data_set.json'))]
    for setup in ('V01', 'V02'):
        name = f'map_data_{setup}.csv'
        files.append((PurePosixPath('BaVI_OA_Dataset/Map') / name, Path(name)))
    for row in rows:
        files.extend(members(row))
    with RemoteZip(manifest['archive'], timeout=160) as archive:
        for source, target in files:
            target = data / target
            if target.is_file():
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix(target.suffix + '.part')
            temp.write_bytes(archive.read(str(source)))
            temp.replace(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path)
    parser.add_argument('worker', type=Path)
    parser.add_argument('--selection', type=Path, default=Path(__file__).with_name('selection.json'))
    parser.add_argument('--models', type=Path, default=ROOT / 'frontend/ratpoc/assets/models')
    parser.add_argument('--worker-src', type=Path, default=ROOT / 'backend/worker/src')
    parser.add_argument('--fetch', action='store_true')
    args = parser.parse_args()
    manifest = json.loads(args.selection.read_text())
    args.data.mkdir(parents=True, exist_ok=True)
    (args.data / 'selection.json').write_text(json.dumps(manifest, indent=2) + '\n')
    if args.fetch:
        fetch(manifest, args.data, manifest['rows'])
    for row in manifest['rows']:
        cid = row['id']
        run_stages(args.data / 'clips' / cid / 'video.mp4', args.worker / cid, args.models, args.worker_src)
