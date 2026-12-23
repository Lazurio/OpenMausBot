# The Henry profile (Lazurio MausBot)

An Organization's Henry runs the Steward team behind the
[GitHub intake](lazurio-github-intake.md). Importing the team copies its texts
into the Environment once; a later release does not reach them. The Henry
profile is the one versioned source, and `henry-profile.mjs` brings an
Environment to it.

| What | Where | How it reaches an Environment |
| --- | --- | --- |
| Shared instructions, the leader's and the workers' souls | [`lazurio/teams/steward.openmaus.json`](../lazurio/teams/steward.openmaus.json); its `release` is the profile's version | `henry-profile.mjs --apply` |
| Recommended model and effort, intake settings, lowest MausBot version | [`lazurio/teams/henry.profile.json`](../lazurio/teams/henry.profile.json) | reported; a person sets the model in the app |
| The program, with the intake and its prompts | a MausBot release | Lazurio Machines, by the version pinned in the Organization's Deployment Repo |
| The `henry-review` skill | the Lazurio Folder | `lazurio update` |

## A fix, from the case to every Henry

1. **Pull request to the profile.** Change the text in `steward.openmaus.json`,
   raise its `release` and add the new hashes to `releases` in
   `henry.profile.json` (the test prints them). A fix in the intake's code or
   prompts is an ordinary change of this repository; raise `minimumMausbot` to
   the release that will carry it. Name no Organization: the repository is
   public. An exception for one Environment is a local addition, not a profile
   change.
2. **Release.** After review and merge, the next MausBot release
   ([runbook](operations/lazurio-fork-release.md)) carries the profile. Its tag
   is the version mark.
   A change of the texts alone does not wait for one: deploy it from its merged
   commit on `main`; the profile's `release` says which text an Environment has.
3. **Deploy**, first to an Environment you run yourself, then to the others.

## Deploying

From a checkout of the release tag (or that merged commit), over the service entry you already have:

```sh
node lazurio/teams/henry-profile.mjs --host SSH_ALIAS            # reads only
node lazurio/teams/henry-profile.mjs --host SSH_ALIAS --apply
```

An Organization Admin in the Environment itself runs the same file without
`--host`. An installed release that carries it has it at
`~/.local/share/lazurio/mausbot/current/lazurio/teams/henry-profile.mjs`.

`--apply` sends every text in one request, each with the text it replaces. The
server (`POST /api/lazurio/team-texts`) checks and writes in one step: while a
bot of the team works it writes nothing and the command waits (`--wait`); when
somebody edited one of the texts since the plan it writes nothing and the
command stops. A MausBot older than `minimumMausbot` has no such request, so the
command stops there too: Lazurio Machines move the program first, then the
texts follow. Reading works on every version.

It restarts nothing. Bots, conversations, memory, sign-ins, models and every
other bot stay as they are, and the command reads the texts back.
`~/Backups/henry-profile/<UTC>/before.team.json` holds the replaced texts. The
output ends with the command that goes back; it names the same `--port`.

The report tells a text's release from its content, because the package version
MausBot shows is the one at import. Exit codes: 0 current, outdated (read only)
or applied, 1 failed, 2 wrong use, 3 stopped, nothing changed.

It stops, and changes nothing, when:

- **somebody edited a text there.** Move what should stay into a file and pass
  `--local FILE`: it is kept after the shared instructions, under its own
  heading that gives it precedence, on every later run without the option. `--replace` overwrites the
  edit.
- **the team is a variant with its own installer** (another package id).
- **a text would be over MausBot's 24,000 bytes.**
