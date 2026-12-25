"""Allow ``python -m app.pipeline``."""

import sys

from app.pipeline.cli import main

if __name__ == "__main__":
    sys.exit(main())
