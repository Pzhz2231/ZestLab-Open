"""Integration tests from aggregate vote to scene entry and final director cue."""
import unittest
from engine.commands import score
from engine.projects import Fault
from rehearse import load_show, rehearse


class Harbor(unittest.TestCase):
    def setUp(self):
        self.nodes = load_show()["content"]["score"]["nodes"]

    def test_majority_controls_route(self):
        for votes, result, counts, middle in [("AAB", "A", [2, 1], "点亮灯塔"),
                                              ("ABB", "B", [1, 2], "举起渔火")]:
            with self.subTest(votes=votes):
                run = rehearse(votes)
                self.assertEqual(run["result"], result)
                self.assertEqual(run["counts"], counts)
                self.assertEqual(run["scenes"], ["雾起", middle, "归港"])
                self.assertEqual(run["phase"], "finished")
                self.assertEqual(run["events"].count("director"), 3)
                self.assertEqual(run["events"][-1], "done")

    def test_tie_pauses(self):
        with self.assertRaisesRegex(ValueError, "并列"):
            rehearse("AB")

    def reject(self, expected):
        with self.assertRaises(Fault) as raised:
            score(self.nodes, [], ready=True)
        self.assertEqual(raised.exception.code, expected)

    def test_duplicate_id(self):
        self.nodes[2]["id"] = self.nodes[0]["id"]
        self.reject("INVALID_SCORE")

    def test_missing_target(self):
        self.nodes[2]["nodes"][0]["relation"] = dict(
            trigger="flow", source=None, seconds=0, condition="",
            target="00000000-0000-4000-8000-000000000077", effect="enter")
        self.reject("DANGLING")

    def test_duplicate_vote_options(self):
        self.nodes[0]["nodes"][0]["interaction"]["options"] = ["甲", "甲"]
        self.reject("INVALID_INTERACTION")

    def test_invalid_condition(self):
        self.nodes[1]["arms"][0]["condition"] = "灯光 == A || B"
        self.reject("INVALID_BRANCH")

    def test_empty_condition(self):
        self.nodes[1]["arms"][0]["condition"] = ""
        self.reject("INCOMPLETE")
