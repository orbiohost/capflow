"""Run the Modal CLI with the tokens from server/.env (the plain `modal` command doesn't read it).

    npm run gpu:deploy        (from server/)  ==  modal deploy modal_app.py
    python modal_cli.py app list
"""
import subprocess
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
sys.exit(subprocess.call([sys.executable, "-m", "modal", *sys.argv[1:]], cwd=Path(__file__).parent))
