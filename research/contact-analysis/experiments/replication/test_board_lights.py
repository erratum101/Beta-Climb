import unittest

import numpy as np

from board_lights import mark_board_lights


class BoardLightingTests(unittest.TestCase):
    def setUp(self):
        self.wall = np.full((200, 200, 3), 110, dtype=np.uint8)
        self.holds = []
        for y in range(0, 200, 40):
            for x in range(0, 200, 40):
                self.holds.append({"color": "unknown", "bbox": [
                    x / 200, y / 200, (x + 20) / 200, (y + 20) / 200]})
        # Cyan middle holds, a green start and a magenta finish.
        for i, bgr in enumerate([(240, 240, 45)] * 3 + [(45, 240, 45), (240, 45, 240)]):
            self.wall[5:16, i * 40 + 5:i * 40 + 16] = bgr

    def test_lit_board_marks_the_five_illuminated_holds(self):
        mark_board_lights(self.wall, self.holds)
        self.assertEqual([i for i, h in enumerate(self.holds) if h.get("lightContrast")], list(range(5)))

    def test_neutral_wall_without_a_finish_pattern_has_no_hint(self):
        self.wall[:, 160:] = 110
        mark_board_lights(self.wall, self.holds)
        self.assertFalse(any("lightContrast" in h for h in self.holds))

    def test_coloured_gym_wall_has_no_board_hint(self):
        for h in self.holds[:10]:
            h["color"] = "purple"
        mark_board_lights(self.wall, self.holds)
        self.assertFalse(any("lightContrast" in h for h in self.holds))
