# SPDX-License-Identifier: GPL-3.0-or-later
"""The program Blender is started with: `blender ... --python runner.py -- --job <folder>`.

Exit codes: 0 done, 2 usage, 3 a Python error nobody caught (Blender's `--python-exit-code 3`), 4 refused before
anything ran, 5 failed part way. None of them is to be trusted alone: `result.json` is, written last.
"""

import os
import sys

# Before our own modules: the folder this file is in is read-only to us, and stays as it was shipped.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ink.run import EXIT_USAGE, run_job  # noqa: E402


def main(argv: list[str]) -> int:
    own = argv[argv.index("--") + 1 :] if "--" in argv else []
    if len(own) != 2 or own[0] != "--job" or not os.path.isdir(own[1]):
        print("usage: blender ... --python runner.py -- --job <folder>", file=sys.stderr)
        return EXIT_USAGE
    return run_job(own[1])


if __name__ == "__main__":
    sys.exit(main(sys.argv))
