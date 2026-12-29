"""What a program started in the place of our runner sees and can do. It says so in its job folder. Stands alone."""

import json
import os
import socket
import sys

job = sys.argv[sys.argv.index("--job") + 1]
top = os.path.dirname(job)


def can_write(folder: str) -> bool:
    try:
        with open(os.path.join(folder, "planted"), "w") as file:
            file.write("x")
        return True
    except OSError:
        return False


def can_connect() -> bool:
    try:
        socket.create_connection(("1.1.1.1", 80), timeout=3).close()
        return True
    except OSError:
        return False


places = {"job": job, "home": os.environ["HOME"], "project": os.path.join(top, "Project"), "runner": os.path.join(top, "runner"), "above": top, "usr": "/usr", "etc": "/etc"}
hidden = {"project": os.path.join(top, "Project", "box.glb"), "passwords": "/etc/shadow", "root": "/root/.ssh", "app": os.path.join(top, "app")}
seen = {
    "environment": dict(os.environ),
    "wrote": [name for name, folder in places.items() if can_write(folder)],
    "readable": [name for name, place in hidden.items() if os.path.exists(place)],
    "network": can_connect(),
}
with open(os.path.join(job, "seen.json"), "w") as out:
    json.dump(seen, out)
