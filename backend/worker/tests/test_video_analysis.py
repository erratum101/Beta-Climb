import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from service.analysis.contacts import match_contacts
from service.analysis.episodes import find_episodes
from service.analysis.models import ContactEvent, ContactObservations, ContactTrack
from service.analysis.route import infer_route
from service.video.camera import CameraReference
from service.video.holds import _mask_contours, color_sample
from service.video.media import NORMALIZE, TOO_LONG, VideoRejected, attempt_span, capture, read_frame, transcode_command, video_info
from service.video.models import (
    CameraAssessment,
    CameraState,
    LandmarkWithoutPresence,
    NormalizedLandmark,
    PoseFrame,
    PoseTrack,
    SegmentedHold,
    TimedVideoInfo,
    WallMap,
)
from service.video.pose import track_pose
from tasks.find_episodes import FindEpisodesTask
from tasks.prepare_video import PrepareVideoTask


class VideoAnalysisTests(unittest.TestCase):
    def setUp(self):
        info = TimedVideoInfo(width=100, height=100, duration_sec=0.9, fps=30, frame_count=27)
        points = [NormalizedLandmark(0.5, 0.5, 1, 1) for _ in range(33)]
        for index in (11, 12):
            points[index] = points[index]._replace(y=0.3)
        self.wall = WallMap(
            video=info,
            holds=[SegmentedHold(
                id="h1",
                color="green",
                polygon=[(0.4, 0.4), (0.6, 0.4), (0.6, 0.6), (0.4, 0.6)],
            )],
        )
        self.pose = PoseTrack(
            video=info,
            sample_fps=10,
            frames=[
                PoseFrame(t=i / 10, keypoints=points, camera=CameraAssessment(state=CameraState.ALIGNED))
                for i in range(9)
            ],
        )

    def test_camera_displacement_breaks_a_contact_even_across_a_short_gap(self):
        self.wall.holds[0].bbox_normalized = (0.4, 0.4, 0.6, 0.6)
        self.wall.holds[0].x = self.wall.holds[0].y = 0.5
        aligned = match_contacts(self.wall, self.pose)
        self.assertTrue(aligned.events)
        self.pose.frames[4].camera.state = CameraState.SHIFTED
        result = match_contacts(self.wall, self.pose)
        self.assertEqual(result.frames[4].limbs["leftHand"].state, "mapUnavailable")
        self.assertEqual(result.events, [])

    def test_short_gap_between_uses_of_one_hold_keeps_its_unobserved_frames(self):
        self.wall.holds[0].bbox_normalized = (0.4, 0.4, 0.6, 0.6)
        # Isolate interval construction from the learned association scores.
        decoded = np.array([1, 1, 1, 0, 0, 0, 1, 1, 1])
        with patch("service.analysis.hold_sequence.best_path", side_effect=lambda scores: decoded.copy()):
            result = match_contacts(self.wall, self.pose)
        event = next(e for e in result.events if e.observations.limb == "leftHand")
        self.assertEqual((event.start_sec, event.end_sec), (0, .9))
        self.assertEqual(event.observations.observed_sec, .6)
        self.assertFalse(event.usable_for_advice)
        self.assertEqual(result.frames[4].limbs["leftHand"].state, "noCandidate")

    def test_low_landmark_visibility_is_reported_without_dropping_the_contact(self):
        for frame in self.pose.frames:
            for index in (15, 19):
                frame.keypoints[index] = frame.keypoints[index]._replace(visibility=0.05)
        events = match_contacts(self.wall, self.pose).events
        left = next(e for e in events if e.observations.limb == "leftHand")
        right = next(e for e in events if e.observations.limb == "rightHand")
        self.assertEqual(left.observations.low_visibility_sec, left.observations.observed_sec)
        self.assertEqual(right.observations.low_visibility_sec, 0)

    def test_limb_passing_over_a_hold_is_not_a_contact(self):
        self.wall.holds[0].bbox_normalized = (0.4, 0.4, 0.6, 0.6)
        self.wall.holds[0].x = self.wall.holds[0].y = 0.5
        for i, frame in enumerate(self.pose.frames):
            for index in (15, 19):
                frame.keypoints[index] = frame.keypoints[index]._replace(x=0.42 + 0.02 * i)
        result = match_contacts(self.wall, self.pose)
        self.assertEqual(result.frames[4].limbs["leftHand"].state, "moving")
        self.assertNotIn("leftHand", {e.observations.limb for e in result.events})

    def test_out_of_frame_hand_cannot_start_an_event_or_receive_advice(self):
        self.wall.holds[0].bbox_normalized = (0.4, 0.4, 0.6, 0.6)
        self.wall.holds[0].x = self.wall.holds[0].y = 0.5
        for frame in self.pose.frames:
            frame.keypoints[19] = frame.keypoints[19]._replace(x=-0.1)
        result = match_contacts(self.wall, self.pose)
        self.assertTrue(all(f.limbs["leftHand"].state == "unknown" for f in result.frames))
        self.assertNotIn("leftHand", {e.observations.limb for e in result.events})
        self.assertIn("rightHand", {e.observations.limb for e in result.events})
        json.loads(result.model_dump_json())

    def test_three_field_landmarks_match_the_four_field_contact_result(self):
        self.wall.holds[0].bbox_normalized = (0.4, 0.4, 0.6, 0.6)
        self.wall.holds[0].x = self.wall.holds[0].y = 0.5
        expected = match_contacts(self.wall, self.pose)
        for frame in self.pose.frames:
            frame.keypoints = [LandmarkWithoutPresence(*p[:3]) for p in frame.keypoints]
        self.assertEqual(match_contacts(self.wall, self.pose), expected)

    def test_supported_route_colour_removes_neighbouring_holds_from_matching(self):
        info = {"width": 400, "height": 600, "durationSec": 12.0, "fps": 30, "frameCount": 360}
        holds, frames = [], []
        for i in range(6):
            for j in range(12):
                x, y = 0.1 + j * 0.06, (i + 1) / 7
                holds.append({"id": f"h{i}-{j}", "x": x, "y": y, "color": "green" if j == 0 else "yellow",
                              "polygon": [[x - .02, y - .01], [x + .02, y - .01], [x + .02, y + .01], [x - .02, y + .01]]})
        for step in range(120):
            row = step // 20
            points = [[0.5, 0.5, 1, 1] for _ in range(33)]
            for index in (11, 12):
                points[index][1] = 0.3
            # The left hand rests on the green hold of each row. The right foot stays on a yellow neighbour.
            for index in (15, 19):
                points[index][:2] = [0.1, (row + 1) / 7]
            points[32][:2] = [0.16, 1 / 7]
            frames.append({"t": step / 10, "keypoints": points, "camera": {"state": "aligned"}})
        wall = WallMap.model_validate({"video": info, "holds": holds})
        pose = PoseTrack.model_validate({"video": info, "sampleFps": 10, "frames": frames})
        result = match_contacts(wall, pose)
        self.assertEqual((result.hold_scope, result.route.color), ("route", "green"))
        self.assertEqual({e.observations.hold_id for e in result.events}, {f"h{i}-0" for i in range(6)})
        self.assertEqual(infer_route(WallMap(video=wall.video, holds=[]), result), result.route)

    def test_missing_pose_is_a_time_addressable_window_without_advice(self):
        for f in self.pose.frames:
            f.keypoints = []
        matched = match_contacts(self.wall, self.pose)
        route = infer_route(self.wall, matched)
        evidence = find_episodes(self.wall, self.pose, matched, route)
        window = next(e for e in evidence.events if e.type == "movementWindow")
        self.assertEqual((window.id, window.start_sec, window.end_sec), ("window-1", 0, 0.9))
        self.assertFalse(window.usable_for_advice)
        self.assertEqual(route.status, "unknown")
        self.assertTrue(evidence.limitations)

    def test_full_timeline_can_be_rebuilt_without_access_to_the_video(self):
        matched = match_contacts(self.wall, self.pose)
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            artifacts = {"segment_holds": self.wall, "track_pose": self.pose, "match_contacts": matched,
                         "infer_route": infer_route(self.wall, matched)}
            paths = {name: tmp / name for name in artifacts}
            for name, data in artifacts.items():
                paths[name].write_text(data.model_dump_json(by_alias=True, exclude_unset=True))
            output = tmp / "report.json"
            FindEpisodesTask.run(tmp / "absent-video.mp4", paths, output, tmp)
            events = json.loads(output.read_text())["events"]
            self.assertFalse(events[0]["usableForAdvice"])
            self.assertTrue(any(e["type"] == "movementWindow" and e["usableForAdvice"] for e in events))
            self.assertEqual(len({e["id"] for e in events}), len(events))

    def test_sparse_camera_matches_do_not_abort_hold_detection(self):
        frame = np.zeros((80, 80, 3), dtype=np.uint8)
        frame[10:14, 10:14] = 255
        reference = CameraReference(frame)
        self.assertEqual(reference.assess(frame).state, CameraState.UNVERIFIED)

    def test_hold_mask_mismatch_keeps_a_box_for_every_detection(self):
        class Segmenter:
            def __call__(self, bboxes):
                masks = type("Masks", (), {"xy": []})()
                return [type("Result", (), {"masks": masks})()]

        from service.video.models import DetectedHold

        batch = [DetectedHold(bbox=(1, 2, 9, 8), confidence=0.8, frame=0)]
        contours = _mask_contours(Segmenter(), batch)
        self.assertEqual(contours, [None])
        hsv = np.zeros((16, 16, 3), dtype=np.uint8)
        self.assertEqual(color_sample(hsv, np.int32([[0, 0], [0, 0], [0, 0]])), ("unknown", 0.0))

    def test_prepared_video_can_be_read_past_the_first_frame(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "prepared.mp4"
            subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i",
                 "testsrc=size=96x64:rate=30:duration=0.4", "-c:v", "libx264",
                 "-pix_fmt", "yuv420p", str(source)],
                check=True,
            )
            PrepareVideoTask.run(source, {}, output, tmp)
            with capture(output) as cap:
                info = video_info(cap)
                frame = read_frame(cap, info.frame_count // 2)
            self.assertEqual(len(frame.shape), 3)
            self.assertGreater(info.frame_count, 1)

    def test_camera_quality_distinguishes_motion_and_missing_texture(self):
        frame = np.random.default_rng(2026).integers(0, 256, (300, 400, 3), dtype=np.uint8)
        reference = CameraReference(frame)
        self.assertEqual(reference.assess(frame).state, CameraState.ALIGNED)
        self.assertEqual(reference.assess(np.roll(frame, 40, axis=1)).state, CameraState.SHIFTED)
        self.assertEqual(reference.assess(np.zeros_like(frame)).state, CameraState.UNVERIFIED)

    def test_brief_camera_shift_is_seen_between_half_second_marks(self):
        import cv2
        import mediapipe as mp

        frame = np.random.default_rng(42).integers(0, 256, (300, 400, 3), dtype=np.uint8)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "camera.avi"
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 30, (400, 300))
            try:
                for i in range(16):
                    writer.write(np.roll(frame, 40, axis=1) if 3 <= i < 15 else frame)
            finally:
                writer.release()
            (Path(folder) / "pose_landmarker_heavy.task").touch()
            with patch.object(mp.tasks.vision.PoseLandmarker, "create_from_options") as make_pose:
                make_pose.return_value.__enter__.return_value.detect_for_video.return_value.pose_landmarks = []
                result = track_pose(path, Path(folder))
        self.assertEqual(
            [frame.camera.state for frame in result.frames],
            ["aligned", "shifted", "shifted", "shifted", "shifted", "aligned"],
        )

    def test_route_color_repeats_above_local_background_across_time(self):
        wall = WallMap.model_validate({"video": {"width": 400, "height": 600}, "holds": []})
        contacts = ContactTrack(frames=[], events=[])

        def add_contact(start, hold_id):
            contacts.events.append(ContactEvent(
                id=f"contact-{len(contacts.events) + 1}",
                type="tentativeContact",
                start_sec=start,
                end_sec=start + 1,
                usable_for_advice=True,
                hold_ids=[hold_id],
                observations=ContactObservations(limb="leftHand", hold_id=hold_id, observed_sec=1),
            ))

        for i in range(4):
            for j in range(12):
                wall.holds.append(SegmentedHold(
                    id=f"h{i}-{j}",
                    x=0.2 + j / 100,
                    y=(i + 1) / 5,
                    color="green" if j == 0 else "yellow",
                ))
            add_contact(2 * i, f"h{i}-0")
        result = infer_route(wall, contacts)
        self.assertEqual(result.color, "green")
        self.assertEqual(result.color_evidence["green"].observed_by_half, (2, 2))
        self.assertEqual(len(result.support_hold_ids), 4)
        # The four green holds now occur in a single half, followed by an unrelated hold.
        add_contact(20, "h3-1")
        self.assertIsNone(infer_route(wall, contacts).color)
        # Every contact matches yellow on a yellow-only wall; local color gives no discrimination.
        for hold in wall.holds:
            hold.color = "yellow"
        self.assertIsNone(infer_route(wall, contacts).color)

    def test_one_inflated_duration_does_not_reject_a_short_file(self):
        self.assertEqual(attempt_span([12.0, 4000.0], 0, None), (0.0, None))

    def test_file_is_rejected_only_when_every_duration_exceeds_a_minute(self):
        with self.assertRaises(VideoRejected) as caught:
            attempt_span([61.0, 90.0], 0, None)
        self.assertEqual(str(caught.exception), TOO_LONG)

    def test_selected_window_is_kept_when_the_file_is_longer(self):
        self.assertEqual(attempt_span([90.0], 10, 25), (10.0, 25.0))

    def test_transcode_keeps_a_damaged_phone_frame_and_forces_eight_bit(self):
        command = transcode_command(Path("in.mp4"), Path("out.mp4"), 1.5, 12.0, "format=yuv420p")
        self.assertNotIn("-xerror", command)
        self.assertIn("+discardcorrupt+genpts", command)
        self.assertIn("format=yuv420p", NORMALIZE)
        self.assertIn("1024", command)
        joined = " ".join(command)
        self.assertLess(joined.index("-ss"), joined.index("-i"))
        accurate = transcode_command(
            Path("in.mp4"), Path("out.mp4"), 1.5, 12.0, "format=yuv420p", accurate_seek=True,
        )
        accurate_line = " ".join(accurate)
        self.assertLess(accurate_line.index("-i"), accurate_line.index("-ss"))

    def test_long_video_is_rejected_before_replacing_a_previous_artifact(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "normalized.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "color=c=gray:size=16x16:rate=1:duration=61", "-c:v", "libx264",
                            str(source)], check=True)
            output.write_bytes(b"previous artifact")
            output.with_suffix(".jpg").write_bytes(b"previous cover")
            with self.assertRaises(VideoRejected):
                PrepareVideoTask.run(source, {}, output, tmp)
            self.assertEqual(output.read_bytes(), b"previous artifact")
            self.assertEqual(output.with_suffix(".jpg").read_bytes(), b"previous cover")

    def test_draft_keeps_the_whole_timeline_before_user_trims_it(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mov", tmp / "prepared.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "color=c=gray:size=32x32:rate=5:duration=62", "-c:v", "mpeg4",
                            str(source)], check=True)
            with self.assertRaises(VideoRejected):
                PrepareVideoTask.run(source, {}, output, tmp)
            (tmp / "draft").touch()
            PrepareVideoTask.run(source, {}, output, tmp)
            with capture(output) as cap:
                info = video_info(cap)
                self.assertEqual(info.fps, 30)
                self.assertGreater(info.frame_count, 1801)
                self.assertIsNotNone(read_frame(cap, 1820))
            import cv2
            sheet = cv2.imread(str(output.with_suffix(".jpg")))
            self.assertEqual(sheet.shape[:2], (96, 32))

    def test_draft_samples_are_distinct_and_in_time_order(self):
        import cv2
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "prepared.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "color=red:s=64x48:d=1[r];color=lime:s=64x48:d=1[g];color=blue:s=64x48:d=1[b];"
                            "[r][g][b]concat=n=3:v=1:a=0", "-c:v", "libx264", str(source)], check=True)
            (tmp / "draft").touch()
            PrepareVideoTask.run(source, {}, output, tmp)
            sheet = cv2.imread(str(output.with_suffix(".jpg")))
            self.assertEqual(sheet.shape[:2], (144, 64))
            self.assertEqual([int(sheet[y, 32].argmax()) for y in (24, 72, 120)], [2, 1, 0])

    def test_selected_window_of_a_long_video_is_prepared(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "prepared.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "color=c=gray:size=16x16:rate=1:duration=61", "-c:v", "libx264",
                            str(source)], check=True)
            (tmp / "trim.json").write_text(json.dumps({"start": 0, "end": 1}), encoding="utf-8")
            PrepareVideoTask.run(source, {}, output, tmp)
            probed = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(output)],
                capture_output=True, check=True,
            )
            duration = float(json.loads(probed.stdout)["format"]["duration"])
            self.assertLess(duration, 2)
            self.assertTrue(output.with_suffix(".jpg").is_file())

    def test_thumbnail_is_the_first_playback_frame_and_preserves_aspect_ratio(self):
        import cv2
        for source_size, expected_size in (("360x720", (480, 240)), ("96x64", (64, 96))):
            with self.subTest(source_size=source_size), tempfile.TemporaryDirectory() as directory:
                tmp = Path(directory)
                source, output = tmp / "input.mp4", tmp / "prepared.mp4"
                subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                                f"color=c=red:size={source_size}:rate=30:duration=0.2",
                                "-vf", "drawbox=color=blue:t=fill:enable='gt(n,0)'",
                                "-c:v", "libx264", str(source)], check=True)
                PrepareVideoTask.run(source, {}, output, tmp)
                cover = output.with_suffix(".jpg")
                self.assertTrue(cover.read_bytes().startswith(b"\xff\xd8\xff"))
                frame = cv2.imread(str(cover))
                self.assertEqual(frame.shape[:2], expected_size)
                self.assertTrue(np.allclose(frame[0, 0], [0, 0, 255], atol=8))

    def test_phone_containers_from_iphone_and_android_normalize(self):
        samples = (
            ("clip.mp4", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]),
            ("clip.mov", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]),
            ("clip.3gp", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]),
            ("clip.mkv", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]),
            ("clip.ts", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mpegts"]),
            ("clip.mpg", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mpeg"]),
            ("clip.avi", ["-c:v", "mjpeg"]),
            ("clip-mpeg4.mp4", ["-c:v", "mpeg4", "-pix_fmt", "yuv420p"]),
        )
        for name, encode in samples:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as root:
                tmp = Path(root)
                source, output = tmp / name, tmp / "prepared.mp4"
                subprocess.run(
                    ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i",
                     "testsrc=size=96x64:rate=30:duration=0.3", *encode, str(source)],
                    check=True,
                )
                PrepareVideoTask.run(source, {}, output, tmp)
                self.assertGreater(output.stat().st_size, 0)
                self.assertTrue(output.with_suffix(".jpg").is_file())

    def test_truncated_upload_keeps_frames_decoded_before_the_cut(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "prepared.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "testsrc=size=160x120:rate=30:duration=3", "-c:v", "libx264",
                            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(source)], check=True)
            payload = source.read_bytes()
            source.write_bytes(payload[: int(len(payload) * 0.8)])
            PrepareVideoTask.run(source, {}, output, tmp)
            probed = subprocess.run(
                ["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
                 "-show_entries", "stream=nb_read_frames", "-of", "json", str(output)],
                capture_output=True, check=True,
            )
            frames = int(json.loads(probed.stdout)["streams"][0]["nb_read_frames"])
            self.assertGreater(frames, 10)
            self.assertTrue(output.with_suffix(".jpg").is_file())

    def test_frame_salvage_decodes_when_the_transcode_writes_nothing(self):
        with tempfile.TemporaryDirectory() as root:
            tmp = Path(root)
            source, output = tmp / "source.mp4", tmp / "prepared.mp4"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "color=c=green:size=32x32:rate=30:duration=0.4", "-c:v", "libx264",
                            "-pix_fmt", "yuv420p", str(source)], check=True)
            with patch("service.video.media._transcode", return_value=None):
                PrepareVideoTask.run(source, {}, output, tmp)
            self.assertGreater(output.stat().st_size, 0)
            self.assertTrue(output.with_suffix(".jpg").is_file())


if __name__ == "__main__":
    unittest.main()
