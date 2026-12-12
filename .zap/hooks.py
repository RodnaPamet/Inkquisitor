"""ZAP baseline hooks for the nightly DAST scan (Phase 7.H-b, 7.H item 2; .github/workflows/dast.yml).

zap-baseline.py loads this file (`--hook=/zap/wrk/.zap/hooks.py`) and calls the functions below by name.

The spider only follows links, and the product's API is read by the pages' scripts, so before the spider runs the
signed-in author's reads are requested here, one by one, from <workspace>/zap-seeds.txt (written by
.zap/sign-in-and-seed.sh from .zap/seeds.txt). Every request carries the session cookie: ZAP adds the
ZAP_AUTH_HEADER / ZAP_AUTH_HEADER_VALUE header to every request it sends to ZAP_AUTH_HEADER_SITE. The passive scan
then reads every response. Each seed's status is written to <workspace>/zap-seed-status.txt, and the workflow fails
when one did not answer 200: a scan that was not signed in would otherwise pass, having read only the sign-in page.

The spider is kept off the sign-out and sign-in endpoints, so the session it was given lasts the whole scan.
"""

SEEDS = '/zap/wrk/zap-seeds.txt'
STATUS = '/zap/wrk/zap-seed-status.txt'

# Regular expressions of URLs the spider must not request.
NEVER_SPIDER = [
    r'.*/signout.*',
    r'.*/api/auth/signout.*',
    r'.*/api/auth/callback/.*',
]


def _status_of(messages):
    """The first response's status code, from the messages accessUrl returns; 0 when there is none."""
    for message in messages or []:
        header = message.get('responseHeader', '') if isinstance(message, dict) else ''
        parts = header.split(' ', 2)
        if len(parts) >= 2 and parts[1].isdigit():
            return int(parts[1])
    return 0


def zap_tuned(zap):
    for pattern in NEVER_SPIDER:
        zap.spider.exclude_from_scan(pattern)
    with open(SEEDS) as f:
        urls = [line.strip() for line in f if line.strip()]
    lines = []
    for url in urls:
        try:
            status = _status_of(zap.core.access_url(url=url, followredirects=False))
        except Exception:  # a refused or broken request is recorded, never raised: the workflow judges the file
            status = 0
        lines.append('%d %s' % (status, url))
    with open(STATUS, 'w') as f:
        f.write('\n'.join(lines) + '\n')
    return zap
