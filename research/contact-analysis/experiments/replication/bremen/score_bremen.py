"""Compare worker output with sparse optical markers and measured hold coordinates from Bremen BaVI."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import ceil, floor
from pathlib import Path

import cv2
import numpy as np

LIMBS = {"left_hand": ("leftHand", (15, 19)), "right_hand": ("rightHand", (16, 20)),
         "left_foot": ("leftFoot", (27, 31)), "right_foot": ("rightFoot", (28, 32))}
PADDING = (0., .1, .25)
SOURCE_SIZE = np.array([1920, 1080])
WORKER_SIZE = np.array([1280, 720])


def read(path):
    return json.loads(path.read_text())


def nearest(markers, at):
    pos = np.searchsorted(markers[:, 0], at)
    rows = markers[max(pos - 1, 0):pos + 1]
    if len(rows):
        row = rows[np.argmin(abs(rows[:, 0] - at))]
        if abs(row[0] - at) <= .025001:
            return row[2:5]
    return None


def inside(point, box, padding):
    lo, hi = box[:2], box[2:]
    delta = (hi - lo) * padding
    return bool(np.all((point >= lo - delta) & (point <= hi + delta)))


def camera_projection(config, camera):
    intrinsic = np.asarray(config['cam_matrix']).reshape(3, 3)
    distortion = np.asarray(config['dist_coeff'])
    r, t = [np.asarray([camera[key][a] for a in 'xyz']) for key in ('rvec', 'tvec')]

    def project(xyz):
        xyz = np.ascontiguousarray(xyz, dtype=float).reshape(-1, 3)
        pixels = cv2.projectPoints(xyz, r, t, intrinsic, distortion)[0].reshape(-1, 2)
        return pixels / SOURCE_SIZE

    return project


def marker_errors(frames, markers, joints, meta, project):
    values = []
    for frame in frames:
        if not meta['start_time'] <= frame['t'] <= meta['end_time']:
            continue
        point = nearest(markers, frame['t'])
        if point is None:
            continue
        xy = project(point)[0]
        if not np.all((xy >= 0) & (xy < 1)):
            continue
        error = None
        if frame['keypoints']:
            guess = np.asarray(frame['keypoints'])[list(joints), :2]
            if np.all((guess >= 0) & (guess <= 1)):
                error = float(np.linalg.norm((guess.mean(axis=0) - xy) * WORKER_SIZE))
        values.append(error)
    return values


def stationary_targets(markers, meta, route, group):
    for second in range(ceil(meta['start_time'] + .2), floor(meta['descent_time'] - .2) + 1):
        points = [nearest(markers, second + offset) for offset in (-.2, 0, .2)]
        if any(point is None for point in points):
            continue
        points = np.asarray(points)
        if np.linalg.norm(points[:, None] - points, axis=2).max() > .04:
            continue
        distances = np.linalg.norm(route[:, 1:] - points[1], axis=1)
        first, second_nearest = np.argsort(distances)[:2]
        radius = .14 if group == 'hands' else .16
        if distances[first] <= radius and distances[second_nearest] - distances[first] >= .08:
            yield second, first


def compare_at(events, limb, second, center, bounds):
    active = [e['observations']['holdId'] for e in events if e['observations']['limb'] == limb
              and e['startSec'] <= second < e['endSec']]
    if len(active) > 1:
        raise ValueError(f'Overlapping predictions for {limb} at {second}s')
    if not active:
        return ['missing'] * len(PADDING)
    return ['agrees' if inside(center, bounds[active[0]], pad) else 'elsewhere' for pad in PADDING]


def summarize(values):
    distances = np.asarray([v for v in values if v is not None])
    return {'visibleMarkers': len(values), 'poseAvailable': len(distances),
            'medianPx': round(float(np.median(distances)), 2) if len(distances) else None,
            'p90Px': round(float(np.percentile(distances, 90)), 2) if len(distances) else None,
            'within2pctDiagonal': int(np.sum(distances <= .02 * np.linalg.norm(WORKER_SIZE)))}


def score(data, worker, route_maps, baseline=None):
    config = read(data / 'data_set.json')
    distances = {'hands': [], 'feet': []}
    samples, clips = [], {}
    for row in read(data / 'selection.json')['rows']:
        cid, meta = row['id'], row['metadata']
        source, work = data / 'clips' / cid, worker / cid
        pose = read(work / 'track_pose.json')
        wall = read(work / 'segment_holds.json')
        assert (pose['video']['width'], pose['video']['height']) == tuple(WORKER_SIZE)
        bounds = {h['id']: np.asarray(h['bbox']) for h in wall['holds']}
        versions = {'current': read(work / 'match_contacts.json')['events']}
        if baseline:
            versions['entry'] = read(baseline / cid / 'match_contacts.json')['events']
        project = camera_projection(config, read(source / 'cam.json'))
        route = np.loadtxt(route_maps / (meta['TrackID'] + '.csv'), delimiter=',', skiprows=1, ndmin=2)
        centers = project(route[:, 1:])
        vertical = project([route[:, 1:].mean(axis=0), route[:, 1:].mean(axis=0) + [0, 0, 1]])
        clip_dist = {'hands': [], 'feet': []}
        for key, (limb, joints) in LIMBS.items():
            if not meta['ground_truth_mask'].get(key) or meta['has_outliers'].get(key):
                continue
            group = 'hands' if 'hand' in key else 'feet'
            markers = np.loadtxt(source / (key + '.csv'), delimiter=',', skiprows=1, ndmin=2)
            if not len(markers):
                continue
            assert np.all(np.diff(markers[:, 0]) >= 0)
            clip_dist[group].extend(marker_errors(pose['frames'], markers, joints, meta, project))
            for second, target in stationary_targets(markers, meta, route, group):
                xy = centers[target]
                if not np.all((xy >= 0) & (xy < 1)):
                    continue
                outcomes = {ver: compare_at(events, limb, second, xy, bounds) for ver, events in versions.items()}
                samples.append({'clip': cid, 'second': second, 'limb': limb, 'group': group,
                                'routeHold': int(route[target, 0]), 'mapCovers': any(inside(xy, b, .1) for b in bounds.values()),
                                'outcomes': outcomes})
        clips[cid] = {'durationSec': pose['video']['durationSec'], 'route': meta['TrackID'],
                      'sourceSha256': sha256((source / 'video.mp4').read_bytes()).hexdigest(),
                      'displayCorrection90deg': 'CCW' if vertical[1, 0] > vertical[0, 0] else 'CW',
                      'markerDistance': {g: summarize(v) for g, v in clip_dist.items()},
                      'stageCompleted': (work / 'find_episodes.json').is_file(),
                      'poseFound': sum(bool(f['keypoints']) for f in pose['frames']), 'poseSamples': len(pose['frames']),
                      'camera': dict(Counter(f['camera']['state'] for f in pose['frames'])),
                      'events': {ver: len(events) for ver, events in versions.items()}}
        for group in distances:
            distances[group].extend(clip_dist[group])
    by_padding = {}
    for index, pad in enumerate(PADDING):
        by_padding[str(pad)] = {ver: {group: dict(Counter(s['outcomes'][ver][index] for s in samples
                                                          if group == 'all' or group == s['group']))
                                     for group in ('all', 'hands', 'feet')} for ver in versions}
    return {'recordings': clips, 'markers': {g: summarize(v) for g, v in distances.items()}, 'proxySamples': len(samples),
            'proxyWithMappedBox': sum(s['mapCovers'] for s in samples), 'proxyByBoxPadding': by_padding, 'samples': samples}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path, help='Directory with selection.json, data_set.json and clips/<id>/')
    parser.add_argument('worker', type=Path)
    parser.add_argument('route_maps', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--baseline', type=Path, help='Optional baseline match_contacts.json against the same wall map')
    args = parser.parse_args()
    results = score(args.data, args.worker, args.route_maps, args.baseline)
    args.output.write_text(json.dumps(results, separators=(',', ':'), allow_nan=False) + '\n')
    print(json.dumps({k: v for k, v in results.items() if k not in ('recordings', 'samples')}, indent=2))
