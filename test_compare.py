import unittest
from fractions import Fraction
from pathlib import Path
from unittest.mock import mock_open, patch

from compare import compare, demo, read_rows, schedule

HERE = Path(__file__).resolve().parent


class CrossoverTests(unittest.TestCase):
    def test_hand_worked_schedule(self):
        # 16 tiles. Each load takes 32 clocks and each compute takes 64.
        self.assertEqual(schedule(8, 8, 8), 32 + 16 * 64)
        self.assertEqual(schedule(8, 8, 8, False), 16 * (32 + 64))
        self.assertEqual(schedule(1, 8, 8), 16 * 32 + 8)

    def test_independent_resource_schedule(self):
        for m in range(1, 17):
            for write in (4, 8, 12, 16, 32):
                for ii in (1, 4, 8):
                    for dual in (False, True):
                        banks = [0] * (2 if dual else 1)
                        writer = compute = 0
                        for index in range(16):
                            slot = index % len(banks)
                            writer = max(writer, banks[slot]) + (255 // write + 1)
                            compute = max(writer, compute) + m * ii
                            banks[slot] = compute
                        self.assertEqual(schedule(m, write, ii, dual), compute)

    def test_example_file_and_boundary(self):
        csv_rows = [row[1:] for row in read_rows(HERE / "examples.csv")]
        self.assertEqual(csv_rows, [row[1:] for row in demo()])
        self.assertEqual([compare(*args)["winner"] for args in csv_rows],
                         ["A", "A", "B", "B", "A", "B", None])
        result = compare(*csv_rows[2])
        self.assertEqual(result["b_target"], Fraction(532 * 500, 656))
        self.assertEqual(result["first_loss"], 6)

    def test_wait_margin_on_both_sides(self):
        for m in range(1, 13):
            for f in range(300, 601):
                for dual in (False, True):
                    a, b = schedule(m, 16, 8, dual), schedule(m, 8, 4, dual)
                    r = compare(a, 500, b, f)
                    if r["winner"] == "A":
                        self.assertLessEqual((a + r["budget"]) * f, b * 500)
                        self.assertGreater((a + r["first_loss"]) * f, b * 500)
                    elif r["winner"] == "B":
                        self.assertLessEqual((b + r["budget"]) * 500, a * f)
                        self.assertGreater((b + r["first_loss"]) * 500, a * f)
                    else:
                        self.assertEqual(a * f, b * 500)

    def test_exact_tie_and_fractional_clocks(self):
        f = Fraction("410.25")
        result = compare(19, f, 20, f)
        self.assertTrue(result["tie_at_limit"])
        self.assertEqual(result["first_loss"], 2)
        self.assertEqual(compare(20, f, 20, f)["winner"], "tie")
        self.assertEqual(compare(10, None, 20, f)["a_target"], f / 2)
        self.assertEqual(compare(10, None, 20, None), {"winner": None})

    def test_invalid_rows(self):
        for row in ("no,2,500,0,400", "no,2.5,500,2,400", "no,,500,2,400",
                    "no,1,-4,2,400", "no,1,NaN,2,400", "no,1,500,2", "no,1,500,2,400,x"):
            data = "case,a_cycles,a_mhz,b_cycles,b_mhz\n" + row
            with patch.object(Path, "open", mock_open(read_data=data)):
                with self.assertRaises(ValueError):
                    list(read_rows(Path("example.csv")))


if __name__ == "__main__":
    unittest.main()
