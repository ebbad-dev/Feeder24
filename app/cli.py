"""FEEDER-24 CLI: python app/cli.py --test <folder like data/test> [--shared <folder with feeders.csv, calendar.csv>] [--out outputs]
Validates input, cleans each window, runs Task A/B models, optimises Task C, writes the 3 submissions + diagnostics."""
import argparse, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.inference import run_pipeline, InputError  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--test", default=str(ROOT / "data" / "raw" / "test")); ap.add_argument("--shared", default=str(ROOT / "data" / "raw"))
ap.add_argument("--models", default=str(ROOT / "models")); ap.add_argument("--out", default=str(ROOT / "outputs"))
a = ap.parse_args()
try:
    run_pipeline(a.test, a.shared, a.models, a.out)
except InputError as e:
    sys.exit(f"INPUT ERROR: {e}")
