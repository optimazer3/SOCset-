#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

revision="${1:-}"
[[ $# -eq 1 && "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 64

exec 9>/run/lock/socset-deploy.lock
flock 9

cd /opt/socset
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
git merge-base --is-ancestor "$revision" refs/remotes/origin/main

status_file=/var/lib/socset/deployed-revision
previous=
if [[ -f "$status_file" ]]; then
  read -r previous < "$status_file"
  if [[ "$previous" == "$revision" ]]; then
    echo "Commit $revision is already deployed"
    exit 0
  fi
  if git merge-base --is-ancestor "$revision" "$previous"; then
    echo "A newer commit is already deployed"
    exit 0
  fi
  git merge-base --is-ancestor "$previous" "$revision"
fi

compose() {
  SOCSET_IMAGE_TAG="$1" docker compose --env-file /etc/socset.env "${@:2}"
}

git checkout --detach "$revision"
if compose "$revision" build app && compose "$revision" up -d --no-build --wait --wait-timeout 90; then
  printf '%s\n' "$revision" > "$status_file.tmp"
  mv -f "$status_file.tmp" "$status_file"
  echo "Deployed $revision"
else
  compose "$revision" logs --tail 35 app >&2 || true
  if [[ -n "$previous" ]]; then
    git checkout --detach "$previous"
    compose "$previous" up -d --no-build --wait --wait-timeout 90 || echo "Rollback failed" >&2
  fi
  exit 1
fi
