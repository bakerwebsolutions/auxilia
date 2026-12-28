# scratch

`1.0.0` · Linux, Python 3.9+

Sessions leave gigabytes in `/tmp`, which is in memory on many machines, and the
commands that would tidy it (`rm -r`, `find -delete`) are rightly denied to them.
This gives each session a temp folder of its own and a cleaner that can only
empty that one.

- **At the start** a hook makes `~/.cache/claude-scratch/<session>`, points
  `TMPDIR` at it (so `mktemp` and most tools follow by themselves) and tells
  Claude about it in three lines.
- **During the work** Claude runs `scratch clean`.
- **At the end** a second hook empties it. A session that crashed is swept a day
  later, by the next one to start.

```
scratch            this session's folder, what is in it, and what a clean would keep
scratch clean      delete what is in it
scratch clean X    delete only the entry named X (a name, never a path)
scratch all        every session's folder and its size (reads only)
```

## Install

```
/plugin install scratch --marketplace bakerwebsolutions/auxilia
```

It starts with the next session.

## What it can't do

There is no way to give it a path. Before it deletes anything:

1. the target is directly inside a session folder that it made;
2. that session is the script's own parent process, so setting another
   session's id doesn't work; the sweep takes only sessions no longer running;
3. no running process has the target open, and nothing is mounted in it;
4. it holds no git changes or commits that exist nowhere else. Those are kept
   until Claude names them.

Links are removed as links. It keeps an honest session from making a mistake; it
isn't a sandbox against a program that sets out to get round it.

A tool that writes to `/tmp` by name still does. What is already in `/tmp`
stays, because nothing records whose it is.

## Removing it

`/plugin uninstall scratch@auxilia`, then delete `~/.cache/claude-scratch`. It
writes nothing anywhere else.

## Tests

`python3 plugins/scratch/tests/test_scratch.py`
