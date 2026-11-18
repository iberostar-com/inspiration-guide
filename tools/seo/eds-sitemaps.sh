#!/usr/bin/env bash
# Operates the per-market Inspiration Guide sitemaps through the AEM admin API.
#
# IMPORTANT: EDS does not read helix-query.yaml / helix-sitemap.yaml from the environment
# branch. It reads the site-level config (content/query.yaml, content/sitemap.yaml in the
# config service) or, if missing, the main branch. Merging changes to those files is not
# enough: run `apply` on every site.
#
# Usage: AEM_ADMIN_TOKEN=... tools/seo/eds-sitemaps.sh <site> <ref> <apply|generate>
#   Sites/refs: inspiration-guide-dev develop | inspiration-guide-qa qa
#               inspiration-guide-stage stage | inspiration-guide main
# Requires bash, curl and jq. The token is read from the environment, never from arguments.
#
# Equivalent API calls (x-auth-token header):
#   POST /config/iberostar-com/sites/<site>/content/{query,sitemap}.yaml   (YAML body)
#   POST /index/iberostar-com/<site>/<ref>/*   {"paths":[...live pages...]}
#   POST /sitemap/iberostar-com/<site>/<ref>/<market>/inspiration-guide/sitemap.xml
set -euo pipefail

ORG=iberostar-com
SITE=${1:?site}
REF=${2:?ref}
ACTION=${3:?action}
LOCALES=(es-es en-us en-gb fr-fr de-de pt-br)
ADMIN=https://admin.hlx.page

# Authenticated admin API call; fails on any HTTP error.
admin() {
  : "${AEM_ADMIN_TOKEN:?AEM_ADMIN_TOKEN is required}"
  curl -sS -f -H "x-auth-token: ${AEM_ADMIN_TOKEN}" "$@"
}

# Polls an admin job until it stops (max ~10 minutes).
wait_job() {
  local url=$1 state
  for _ in $(seq 1 120); do
    state=$(admin "$url" | jq -r '.state')
    [[ $state == stopped ]] && return 0
    sleep 5
  done
  echo "Job did not finish: $url" >&2
  return 1
}

# Uploads the repository helix-query.yaml and helix-sitemap.yaml as the site-level config.
push_config() {
  local file
  for file in query sitemap; do
    echo "Uploading helix-$file.yaml as site config content/$file.yaml"
    admin -X POST -H 'content-type: text/yaml' --data-binary "@helix-$file.yaml" \
      "$ADMIN/config/$ORG/sites/$SITE/content/$file.yaml" >/dev/null
  done
}

# Lists the published Inspiration Guide pages (bulk status job), excluding JSON/XML resources.
live_paths() {
  local job
  job=$(admin -X POST -H 'content-type: application/json' \
    "$ADMIN/status/$ORG/$SITE/$REF/*" -d '{"paths":["/*"],"select":["live"]}' | jq -r '.links.self')
  wait_job "$job"
  admin "$job/details" | jq -r '.data.resources[] | select(.publishLastModified != null) | .path' \
    | grep -E '^/[a-z]{2}-[a-z]{2}/inspiration-guide(/|$)' | grep -vE '\.[a-z0-9]+$'
}

# Reindexes every published page so the indices reflect the current query config.
# Only needed after changing index definitions; regular publishing indexes automatically.
reindex() {
  local body job
  body=$(live_paths | jq -R . | jq -sc '{paths: .}')
  echo "Reindexing $(jq '.paths | length' <<<"$body") live pages"
  job=$(admin -X POST -H 'content-type: application/json' "$ADMIN/index/$ORG/$SITE/$REF/*" -d "$body" \
    | jq -r '.links.self // empty')
  if [[ -n $job ]]; then wait_job "$job"; fi
}

# Regenerates the six market sitemaps. Needed after a config or cdn.prod.host change
# (e.g. go-live); regular publishing regenerates them automatically.
# Index updates are asynchronous: after `reindex`, allow a few minutes before checking.
generate() {
  for l in "${LOCALES[@]}"; do
    echo "Generating /$l/inspiration-guide/sitemap.xml"
    admin -X POST "$ADMIN/sitemap/$ORG/$SITE/$REF/$l/inspiration-guide/sitemap.xml" >/dev/null
  done
}

case $ACTION in
  # After any change to helix-query.yaml or helix-sitemap.yaml.
  apply) push_config; reindex; generate ;;
  # Only regenerate, e.g. after changing cdn.prod.host.
  generate) generate ;;
  *) echo "Unknown action: $ACTION (use apply or generate)" >&2; exit 2 ;;
esac
