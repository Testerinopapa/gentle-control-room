"""Validate locally supplied policy text. Block network I/O even for nested records."""
import json
import sys
from importlib.metadata import version

blocked = False

def offline(event, args):
    global blocked
    if event in {"socket.getaddrinfo", "socket.gethostbyname", "socket.connect",
                 "socket.sendto", "socket.sendmsg"}:
        blocked = True
        raise PermissionError("offline review")

sys.addaudithook(offline)
from checkdmarc.dmarc import parse_dmarc_record, DMARCSyntaxError
from checkdmarc.spf import parse_spf_record, SPFSyntaxError

def evaluate(parse, record, domain):
    global blocked
    blocked = False
    if not isinstance(record, str) or not 0 < len(record) <= 4096:
        raise ValueError()
    try:
        result = parse(record, domain, timeout=1, retries=1)
        state = "warnings" if result["warnings"] else "valid"
    except (DMARCSyntaxError, SPFSyntaxError):
        state = "invalid"
    except Exception:
        if not blocked:
            raise
    return "requires-dns" if blocked else state

data = json.load(sys.stdin.buffer)
print(json.dumps({"version": version("checkdmarc"),
                  "spf": evaluate(parse_spf_record, data["spf"], data["domain"]),
                  "dmarc": evaluate(parse_dmarc_record, data["dmarc"], data["domain"])}))
