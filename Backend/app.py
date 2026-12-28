"""Vercel entrypoint. Keep the existing src imports usable in local and hosted runs."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from main import app  # noqa: E402,F401
