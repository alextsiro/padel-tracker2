#!/usr/bin/env bash
# Create the GitHub Project (v2) board for padel-tracker2 and fill it with the
# existing issues. Run once, from a machine where gh is logged in as the owner:
#   gh auth refresh -s project
#   bash scripts/create-project-board.sh
# Requires gh and jq.
set -euo pipefail

OWNER="alextsiro"
REPO="padel-tracker2"
TITLE="Padel Tracker"

NUMBER=$(gh project create --owner "$OWNER" --title "$TITLE" --format json | jq -r .number)
PROJECT_ID=$(gh project view "$NUMBER" --owner "$OWNER" --format json | jq -r .id)
gh project link "$NUMBER" --owner "$OWNER" --repo "$OWNER/$REPO"
echo "Created project #$NUMBER"

# Replace the default Status options with the board columns.
STATUS_ID=$(gh project field-list "$NUMBER" --owner "$OWNER" --format json |
  jq -r '.fields[] | select(.name=="Status") | .id')
gh api graphql -f query='
  mutation($field: ID!) {
    updateProjectV2Field(input: {
      fieldId: $field
      singleSelectOptions: [
        {name: "Backlog", color: GRAY, description: ""}
        {name: "Ready", color: BLUE, description: ""}
        {name: "In progress", color: YELLOW, description: ""}
        {name: "In review", color: PURPLE, description: ""}
        {name: "Done", color: GREEN, description: ""}
      ]
    }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } }
  }' -f field="$STATUS_ID" >/dev/null

gh project field-create "$NUMBER" --owner "$OWNER" --name Priority \
  --data-type SINGLE_SELECT --single-select-options "p0,p1,p2" >/dev/null
gh project field-create "$NUMBER" --owner "$OWNER" --name Agent \
  --data-type SINGLE_SELECT --single-select-options "backend,frontend,testing,infra,docs" >/dev/null

FIELDS=$(gh project field-list "$NUMBER" --owner "$OWNER" --format json)
field_id() { jq -r --arg f "$1" '.fields[] | select(.name==$f) | .id' <<<"$FIELDS"; }
option_id() {
  jq -r --arg f "$1" --arg o "$2" \
    '.fields[] | select(.name==$f) | .options[] | select(.name==$o) | .id' <<<"$FIELDS"
}
set_field() { # item, field name, option name
  gh project item-edit --project-id "$PROJECT_ID" --id "$1" \
    --field-id "$(field_id "$2")" --single-select-option-id "$(option_id "$2" "$3")" >/dev/null
}

# Every open issue goes to Backlog, except first-milestone issues without an
# open dependency, which go to Ready. Priority and Agent mirror the labels.
gh issue list --repo "$OWNER/$REPO" --state open --limit 200 \
  --json number,url,labels,milestone,body |
  jq -c 'sort_by(.number)[]' | while read -r issue; do
  url=$(jq -r .url <<<"$issue")
  item=$(gh project item-add "$NUMBER" --owner "$OWNER" --url "$url" --format json | jq -r .id)
  priority=$(jq -r '[.labels[].name | select(startswith("priority:"))][0] // "" | sub("priority:"; "")' <<<"$issue")
  agent=$(jq -r '[.labels[].name | select(startswith("agent:"))][0] // "" | sub("agent:"; "")' <<<"$issue")
  status="Backlog"
  if jq -e '(.milestone.title // "" | startswith("M1")) and (.body | test("Blocked by #") | not)' \
    <<<"$issue" >/dev/null; then
    status="Ready"
  fi
  set_field "$item" Status "$status"
  [[ -n "$priority" ]] && set_field "$item" Priority "$priority"
  [[ -n "$agent" ]] && set_field "$item" Agent "$agent"
  echo "Added #$(jq -r .number <<<"$issue") -> $status"
done

cat <<MSG

Done: https://github.com/users/$OWNER/projects/$NUMBER

GitHub has no API for project views, so add these two by hand:
  1. Board view: New view > Board (it groups by Status).
  2. Roadmap view: New view > Roadmap, then Group by > Milestone.
MSG
