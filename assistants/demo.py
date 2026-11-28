#!/usr/bin/env python3
"""Provision and switch three Assistant extension examples on a disposable local OC."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import ProxyHandler, Request, build_opener


ASSISTANTS = "/api/management/assistants"
REGISTRATIONS = "/api/management/service-registrations"
TOKEN = os.environ.get("OC_EXTENSION_DEMO_TOKEN", "admin-token")
HTTP = build_opener(ProxyHandler({}))


def api(base, path, method="GET", body=None, revision=None):
    headers = {"Authorization": "Bearer " + TOKEN, "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if revision is not None:
        headers["If-Match"] = '"' + str(revision) + '"'
    try:
        with HTTP.open(Request(base + path, data=data, headers=headers, method=method), timeout=15) as response:
            return json.load(response)
    except HTTPError as error:
        raise RuntimeError(f"{method} {path} returned {error.code}: {error.read().decode()}") from error


def build_and_register(args, tenant, package, version, previous=None):
    build = Path(__file__).with_name("build.py")
    digest = subprocess.check_output([
        sys.executable, str(build), package, version, "--api", str(args.api), "--out", str(args.staging)
    ], text=True).strip()
    installed = api(args.backend, "/api/management/assistant-extensions/install", "POST", {"sha256": digest})
    assert installed["version"] == version and installed["sha256"] == digest
    options = api(args.backend, REGISTRATIONS + "/executions?kind=HANDLER")
    option = next(value for value in options if value["execution"]["reference"] == "extension:" + digest)
    contract = {
        "basics": {"id": "", "name": option["label"], "purpose": "Assistant extension demo",
                   "owner": "", "version": "1.0.0", "type": None},
        "execution": option["execution"],
        "interaction": option["interaction"],
        "composition": {"topLevelRoutable": False, "dependencies": []},
        "handler": {**option["handlerDefaults"], "parameters": "{}"},
        "tenantTargets": [tenant],
        "intent": {"entryCues": [], "semanticDomains": [], "planAfterDomains": [],
                   "semanticScope": "", "activeSwitchPolicy": "DETERMINISTIC_ONLY"},
    }
    if previous:
        original = api(args.backend, REGISTRATIONS + "/" + previous["registration"])["registration"]
        draft = api(args.backend, REGISTRATIONS + "/" + original["id"] + "/new-version",
                    "POST", {"version": None}, original["revision"])["registration"]
        contract["basics"]["id"] = draft["contract"]["basics"]["id"]
        contract["basics"]["version"] = draft["contract"]["basics"]["version"]
        path = REGISTRATIONS + "/" + draft["id"]
        draft = api(args.backend, path, "PUT", contract, draft["revision"])["registration"]
    else:
        draft = api(args.backend, REGISTRATIONS, "POST", {"kind": "HANDLER", "contract": contract})["registration"]
        path = REGISTRATIONS + "/" + draft["id"]
    for action, body in (("submit", None), ("review", None), ("release", {"confirm": True})):
        draft = api(args.backend, path + "/" + action, "POST", body, draft["revision"])["registration"]
    api(args.backend, path + "/grants/" + tenant, "PUT", {"enabled": True, "confirm": True}, 0)
    return {"digest": digest, "registration": draft["id"], "version": version}


def binding(package, team=None):
    return [{"event": "chat.opened", "registration_id": package["registration"],
             "enabled": True, "parameters": json.dumps({"team": team} if team else {})}]


def create_assistant(args, name, package, team=None):
    draft = api(args.backend, ASSISTANTS, "POST", {
        "name": name, "purpose": "Versioned Assistant extension demo", "enabled": True, "icon": "initials",
        "default_language": "en", "capability_ids": ["agent.general_chat"], "default_agent_id": "agent.general_chat",
        "intent_implementation": "INTENT_ENGINE", "lifecycle_bindings": binding(package, team),
    })
    path = ASSISTANTS + "/" + draft["number"]
    access = api(args.backend, path + "/security")
    api(args.backend, path + "/security", "PUT", {
        "all_active_members": False, "member_ids": [access["effectiveMemberId"]],
        "group_ids": [], "roles": ["admin"], "confirm": True,
    }, access["policy"]["revision"])
    api(args.backend, path + "/apply", "POST", {"confirm": True}, draft["revision"])
    return draft["number"]


def set_version(args, number, package, publish):
    path = ASSISTANTS + "/" + number
    current = api(args.backend, path)
    saved = api(args.backend, path, "PATCH", {"lifecycle_bindings": binding(package, "Design Studio")}, current["revision"])
    if publish:
        api(args.backend, path + "/apply", "POST", {"confirm": True}, saved["revision"])
    return saved["revision"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("setup", "stage-upgrade", "apply-upgrade", "rollback", "show-versions"))
    parser.add_argument("--backend", default="http://127.0.0.1:18090")
    parser.add_argument("--staging", required=True, type=Path)
    parser.add_argument("--api", required=True, type=Path)
    parser.add_argument("--state", required=True, type=Path)
    args = parser.parse_args()
    origin = urlparse(args.backend)
    if origin.scheme != "http" or origin.hostname not in ("localhost", "127.0.0.1") or origin.path:
        parser.error("Use a loopback HTTP OC preview origin")
    if args.phase == "setup":
        if args.state.exists():
            parser.error("Use a new state path on a fresh preview database")
        tenant = api(args.backend, ASSISTANTS + "/10000001")["tenant_id"]
        first = build_and_register(args, tenant, "welcome-card", "1.0.0")
        static = build_and_register(args, tenant, "getting-started", "1.0.0")
        state = {"tenant": tenant, "first": first, "static": static,
                 "a": create_assistant(args, "Design Studio", first, "Design Studio"),
                 "b": create_assistant(args, "Service Desk", first, "Service Desk"),
                 "c": create_assistant(args, "Quick Start", static)}
    else:
        state = json.loads(args.state.read_text())
        if args.phase == "stage-upgrade":
            state["second"] = build_and_register(args, state["tenant"], "welcome-card", "1.1.0", state["first"])
            state["pending"] = set_version(args, state["a"], state["second"], publish=False)
        elif args.phase == "apply-upgrade":
            api(args.backend, ASSISTANTS + "/" + state["a"] + "/apply", "POST", {"confirm": True}, state["pending"])
        elif args.phase == "rollback":
            set_version(args, state["a"], state["first"], publish=True)
        else:
            set_version(args, state["a"], state["second"], publish=True)
    args.state.write_text(json.dumps(state, indent=2) + "\n")
    print(args.phase, dict((label, state[label]) for label in ("a", "b", "c")))


if __name__ == "__main__":
    main()
