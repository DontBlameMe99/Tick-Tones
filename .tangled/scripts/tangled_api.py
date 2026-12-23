#!/usr/bin/env python3
import argparse
import datetime
import json
import os
import subprocess
import sys
import urllib.parse

PDS = os.environ.get("TANGLED_PDS_URL", "https://pds.dontblameme.dev")
HANDLE = os.environ.get("TANGLED_APP_HANDLE", "dontblameme.dontblameme.dev")
KNOT = os.environ.get("TANGLED_REPO_KNOT") or os.environ.get("TANGLED_KNOT_URL")
if KNOT and not KNOT.startswith("http"):
    KNOT = "https://" + KNOT
REPO_DID = os.environ.get("TANGLED_REPO_REPO_DID")
APP_PASSWORD = os.environ.get("TANGLED_APP_PASSWORD")


def fail(message):
    print(message, file=sys.stderr)
    raise SystemExit(1)


def curl(method, url, data=None, token=None, auth="Bearer", allow_status=False):
    cmd = ["curl", "-sS", "-X", method, "-A", "tangled-ci/1.0"]
    if token:
        cmd += ["-H", f"Authorization: {auth} {token}"]
    if data is not None:
        cmd += ["-H", "Content-Type: application/json", "--data-binary", "@-"]
    status_file = None
    if allow_status:
        status_file = "/proc/self/fd/3"
        cmd += ["-w", "\n%{http_code}"]
    cmd.append(url)
    proc = subprocess.run(cmd, input=json.dumps(data) if data is not None else None,
                          text=True, capture_output=True)
    body = proc.stdout
    if proc.returncode != 0:
        fail(f"curl {method} {url} failed: {proc.stderr.strip()}")
    if allow_status:
        body, _, status = body.rpartition("\n")
        try:
            status = int(status)
        except ValueError:
            fail(f"unexpected curl status for {method} {url}: {status!r}")
        return status, body
    try:
        return json.loads(body) if body else {}
    except json.JSONDecodeError:
        fail(f"invalid JSON from {method} {url}: {body[:300]}")


def login():
    if not APP_PASSWORD:
        fail("TANGLED_APP_PASSWORD is missing")
    result = curl("POST", f"{PDS}/xrpc/com.atproto.server.createSession",
                  {"identifier": HANDLE, "password": APP_PASSWORD})
    return result["accessJwt"], result["did"]


def service_token(access, aud, lxm):
    query = urllib.parse.urlencode({"aud": aud, "lxm": lxm})
    result = curl("GET", f"{PDS}/xrpc/com.atproto.server.getServiceAuth?{query}", token=access)
    return result["token"]


def parse_at_uri(uri):
    if not uri.startswith("at://"):
        fail(f"not an AT URI: {uri}")
    rest = uri[len("at://"):]
    repo, collection, rkey = rest.split("/", 2)
    return repo, collection, rkey


def resolve_ticket(ticket):
    if not ticket:
        ticket = os.environ.get("TANGLED_PR_AT_URI") or os.environ.get("PR_AT_URI")
    if not ticket:
        fail("no ticket specified and TANGLED_PR_AT_URI is unset")
    if not ticket.startswith("at://"):
        if not REPO_DID:
            fail("TANGLED_REPO_REPO_DID is required for a ticket number")
        ticket = f"at://{REPO_DID}/org.tangled.track.ticket/{ticket}"
    return ticket


def get_ticket_record(ticket, access=None):
    uri = resolve_ticket(ticket)
    repo, collection, rkey = parse_at_uri(uri)
    query = urllib.parse.urlencode({"repo": repo, "collection": collection, "rkey": rkey})
    token = service_token(access, repo, "com.atproto.repo.getRecord") if access else None
    result = curl("GET", f"{KNOT}/xrpc/com.atproto.repo.getRecord?{query}", token=token)
    return uri, result["cid"], result["value"]


def list_comments(access, repo_did, ticket_uri, marker, owner_did):
    matches = []
    cursor = None
    list_token = service_token(access, repo_did, "com.atproto.repo.listRecords")
    while True:
        params = {"repo": repo_did, "collection": "org.tangled.feed.comment", "limit": "100"}
        if cursor:
            params["cursor"] = cursor
        result = curl("GET", f"{KNOT}/xrpc/com.atproto.repo.listRecords?{urllib.parse.urlencode(params)}", token=list_token)
        for record in result.get("records", []):
            value = record.get("value", {})
            if value.get("x-tngl-editor") != owner_did:
                continue
            if (value.get("subject") or {}).get("uri") != ticket_uri:
                continue
            text = (value.get("body") or {}).get("text", "")
            if marker and marker not in text:
                continue
            matches.append((record["uri"], record["cid"], value))
        cursor = result.get("cursor")
        if not cursor:
            break
    return matches


def delete_comment(access, owner_did, uri):
    repo, collection, rkey = parse_at_uri(uri)
    token = service_token(access, repo, "com.atproto.repo.deleteRecord")
    curl("POST", f"{KNOT}/xrpc/com.atproto.repo.deleteRecord", {
        "repo": repo,
        "collection": collection,
        "rkey": rkey,
    }, token=token)


def upsert_comment(ticket, body, marker):
    access, owner_did = login()
    repo_did = REPO_DID
    if not repo_did or not KNOT:
        fail("TANGLED_REPO_REPO_DID and TANGLED_REPO_KNOT are required")
    ticket_uri, ticket_cid, _ = get_ticket_record(ticket, access)
    matches = list_comments(access, repo_did, ticket_uri, marker, owner_did)
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    record = {
        "$type": "org.tangled.feed.comment",
        "subject": {"$type": "com.atproto.repo.strongRef", "uri": ticket_uri, "cid": ticket_cid},
        "body": {"$type": "org.tangled.markup.markdown", "text": body.strip()},
        "createdAt": now,
    }
    if matches:
        uri, _, existing = matches[0]
        _, collection, rkey = parse_at_uri(uri)
        if existing.get("createdAt"):
            record["createdAt"] = existing["createdAt"]
        token = service_token(access, repo_did, "com.atproto.repo.putRecord")
        curl("POST", f"{KNOT}/xrpc/com.atproto.repo.putRecord", {
            "repo": repo_did,
            "collection": collection,
            "rkey": rkey,
            "record": record,
        }, token=token)
        print(f"updated comment {uri}")
    else:
        token = service_token(access, repo_did, "com.atproto.repo.createRecord")
        result = curl("POST", f"{KNOT}/xrpc/com.atproto.repo.createRecord", {
            "repo": repo_did,
            "collection": "org.tangled.feed.comment",
            "record": record,
        }, token=token)
        print(f"created comment {result.get('uri')}")


def delete_comments(ticket, marker):
    access, owner_did = login()
    if not REPO_DID or not KNOT:
        fail("TANGLED_REPO_REPO_DID and TANGLED_REPO_KNOT are required")
    ticket_uri, _, _ = get_ticket_record(ticket, access)
    matches = list_comments(access, REPO_DID, ticket_uri, marker, owner_did)
    for uri, _, _ in matches:
        delete_comment(access, owner_did, uri)
        print(f"deleted comment {uri}")
    if not matches:
        print("no matching comment to delete")


def create_issue(args):
    access, owner_did = login()
    if not REPO_DID or not KNOT:
        fail("TANGLED_REPO_REPO_DID and TANGLED_REPO_KNOT are required")
    body = read_body(args)
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    record = {
        "$type": "org.tangled.track.ticket",
        "title": {"$type": "org.tangled.markup.markdown#inline", "text": args.title},
        "body": {"$type": "org.tangled.markup.markdown", "text": body},
        "createdAt": now,
        "state": "open",
    }
    token = service_token(access, REPO_DID, "com.atproto.repo.createRecord")
    result = curl("POST", f"{KNOT}/xrpc/com.atproto.repo.createRecord", {
        "repo": REPO_DID,
        "collection": "org.tangled.track.ticket",
        "record": record,
    }, token=token)
    print(result.get("uri", ""))


def read_body(args):
    if getattr(args, "body_file", None):
        with open(args.body_file, encoding="utf-8") as stream:
            return stream.read()
    return getattr(args, "body", "") or ""


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("comment")
    c.add_argument("--ticket", default=None)
    c.add_argument("--body", default="")
    c.add_argument("--body-file")
    c.add_argument("--marker", default="")
    c.add_argument("--delete", action="store_true")
    p = sub.add_parser("pr-context")
    p.add_argument("--ticket", default=None)
    p.add_argument("--body-out")
    p.add_argument("--target-branch-out")
    i = sub.add_parser("issue-create")
    i.add_argument("--title", required=True)
    i.add_argument("--body", default="")
    i.add_argument("--body-file")
    args = parser.parse_args()
    if args.cmd == "comment":
        if args.delete:
            delete_comments(args.ticket, args.marker)
        else:
            upsert_comment(args.ticket, read_body(args), args.marker)
    elif args.cmd == "pr-context":
        access = None
        if APP_PASSWORD:
            access, _ = login()
        _, _, value = get_ticket_record(args.ticket, access)
        if args.body_out:
            with open(args.body_out, "w", encoding="utf-8") as stream:
                stream.write(((value.get("body") or {}).get("text") or ""))
        else:
            print(((value.get("body") or {}).get("text") or ""))
        if args.target_branch_out:
            with open(args.target_branch_out, "w", encoding="utf-8") as stream:
                stream.write((value.get("targetBranch") or "") + "\n")
    elif args.cmd == "issue-create":
        create_issue(args)

if __name__ == "__main__":
    main()
