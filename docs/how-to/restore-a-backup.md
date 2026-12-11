# Restore a backup

How to get your books back from a backup after a bad day: a disk that failed, a book that was damaged, or a
copy you need to look at as it was.
<!-- help: skip -->
For what a backup holds and how it is checked, see
[Back up, verify and restore your book](back-up-and-restore.md).
<!-- help: end -->

Restoring replaces files, so you do it from the command line with Rastrata stopped, never from the screen.
Your backups keep running on their own until then, and nothing else in Rastrata ever waits for one.

## Choose the backup

Open **Settings, Backups and export**. Under **Your backups** each backup says when it was made, how it was
made and whether it passed its check, newest first. The command line lists the same backups:

```sh
rastrata backup list
```

Restore the newest backup that passed its check unless you know you need an older one. If you are not sure
a backup is good, select **Test restore** beside it first: it rebuilds your books from that backup in a
temporary folder and compares them with the books you have now, without touching either.

## Restore it

If you installed Rastrata (see [Install Rastrata](install-rastrata.md)), the command already knows where your
book and its backups are:

```sh
rastrata stop
rastrata restore latest --replace
rastrata start
```

- `latest` is the newest backup in the backup folder. Name a backup id or a backup file instead to restore
  that one, and put the options after it.
- It checks the backup first, exactly as **Check** does on the screen, and installs nothing unless every
  check passes.
- It will not overwrite your books unless you pass `--replace`. With it, it first keeps everything it
  replaces in a folder named `book.sqlite.replaced-<time>` beside your books, so you can go back.
- It refuses, and says to stop Rastrata, while Rastrata has your books open. Backups you moved with
  `rastrata backup folder` are looked for there.

To look before you replace anything, restore to a new place first:

```sh
rastrata restore latest --to /path/to/look-at.sqlite
```

<!-- help: skip -->
In a copy built from the repository the command needs the offline tool, which runs from the repository (it
finds `apps/api/src/tool.ts` and needs Bun on the path), or from `RASTRATA_TOOL` set to a command that runs
it, and `--to` is required:

```sh
rastrata restore latest --to /path/to/book.sqlite --replace
```
<!-- help: end -->

The first time Rastrata starts on the restored books it may read every entry again: seconds for a small
book, minutes for a big one. It happens once. Add `--quick` to skip that reading in the command itself when
you are in a hurry; the file checks still run, and Rastrata reads the entries when it starts anyway.

## After a restore

- **Anything you changed after the backup was made is not in it.** Enter it again, or import the statements
  again (lines already in the books are not imported twice).
- **Check your agents' access.** A backup holds the access you had given agents when it was made, so a
  token you revoked after that works again. The command says so when the restored book has active tokens:
  run `rastrata tokens list` and revoke it again.
- **Your Stripe key and owner key are not in a backup.** They are private files beside your books, so keep
  your own copy of them.
- **An agent may have requests the restored book never saw.** Check `rastrata operations requests` before
  resuming any of them.
