"""python3 plugins/scratch/tests/test_scratch.py. Every test works in a folder of its own, never the real one."""
import importlib.machinery, importlib.util, os, subprocess, sys, tempfile, time, unittest

sys.dont_write_bytecode = True
BIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bin", "scratch")
loader = importlib.machinery.SourceFileLoader("scratch", BIN)
s = importlib.util.module_from_spec(importlib.util.spec_from_loader("scratch", loader))
loader.exec_module(s)
ME = "11111111-2222-3333-4444-555555555555"
OTHER = "99999999-2222-3333-4444-555555555555"


class Scratch(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory()
        self.addCleanup(self.t.cleanup)
        self.top = os.path.realpath(self.t.name)
        s.ROOT = os.path.join(self.top, "root")
        self.outside = self.file(os.path.join(self.top, "outside", "precious"))
        self.path = self.session(ME, os.getppid())
        os.environ["CLAUDE_CODE_SESSION_ID"] = ME

    def file(self, p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as f:
            f.write("x")
        return p

    def session(self, sid, pid, start=None):
        p = s.folder(sid)
        os.makedirs(p)
        with open(os.path.join(p, s.OWNER), "w") as f:
            s.json.dump({"pid": pid, "start": start or s.proc_start(pid)}, f)
        return p

    def refused(self, *args):
        with self.assertRaises(SystemExit) as e:
            s.main(list(args))
        self.assertTrue(e.exception.code)

    def test_cleans_its_own(self):
        self.file(self.path + "/a/b/c")
        self.file(self.path + "/log")
        s.main(["clean"])
        self.assertEqual(s.entries(self.path), [])
        self.assertTrue(os.path.exists(self.outside))

    def test_takes_no_path(self):
        self.file(self.path + "/a/b")
        for bad in (self.outside, "../" + os.path.basename(self.path), "..", ".", "", "a/b", "/", "~", s.OWNER, "nothing"):
            self.refused("clean", bad)
        self.refused("clean", "a", "b")
        self.refused("rm", "a")
        self.assertTrue(os.path.exists(self.path + "/a/b"))
        self.assertTrue(os.path.exists(self.outside))

    def test_a_name_deletes_only_that(self):
        self.file(self.path + "/a/x")
        self.file(self.path + "/b/x")
        s.main(["clean", "a"])
        self.assertEqual(s.entries(self.path), ["b"])

    def test_links_are_not_followed(self):
        os.symlink(os.path.dirname(self.outside), self.path + "/link")
        os.makedirs(self.path + "/d")
        os.symlink(os.path.dirname(self.outside), self.path + "/d/link")
        s.main(["clean"])
        self.assertEqual(s.entries(self.path), [])
        self.assertTrue(os.path.exists(self.outside))

    def test_a_session_folder_that_is_a_link_is_refused(self):
        os.rename(self.path, self.top + "/moved")
        os.symlink(self.top + "/moved", self.path)
        self.refused("clean")

    def test_another_running_session_is_refused(self):
        p = subprocess.Popen(["sleep", "60"])
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        other = self.session(OTHER, p.pid)
        f = self.file(other + "/theirs")
        os.environ["CLAUDE_CODE_SESSION_ID"] = OTHER
        self.refused("clean")
        os.utime(f, (0, 0)), os.utime(other + "/" + s.OWNER, (0, 0)), os.utime(other, (0, 0))
        s.sweep()
        self.assertTrue(os.path.exists(f))

    def test_the_sweep_takes_only_old_dead_sessions(self):
        old = self.session(OTHER, 2**22 + 5, "1")
        new = self.session("88888888-2222-3333-4444-555555555555", 2**22 + 5, "1")
        self.file(old + "/a"), self.file(new + "/a"), self.file(s.ROOT + "/not-a-session/a")
        for p in (old + "/a", old + "/" + s.OWNER, old):
            os.utime(p, (time.time() - s.SWEEP_AFTER - 60,) * 2)
        s.sweep()
        self.assertFalse(os.path.exists(old))
        self.assertTrue(os.path.exists(new + "/a"))
        self.assertTrue(os.path.exists(s.ROOT + "/not-a-session/a"))

    def test_in_use_is_kept(self):
        os.makedirs(self.path + "/busy")
        p = subprocess.Popen(["sleep", "60"], cwd=self.path + "/busy")
        try:
            self.file(self.path + "/idle")
            s.main(["clean"])
            self.assertEqual(s.entries(self.path), ["busy"])
        finally:
            p.kill(), p.wait()

    def test_git_work_is_kept_until_named(self):
        r = self.path + "/copy/repo"
        os.makedirs(r)
        subprocess.run(["git", "init", "-q", r], check=True)
        self.file(r + "/new")
        s.main(["clean"])
        self.assertTrue(os.path.exists(r + "/new"))
        s.main(["clean", "copy"])
        self.assertEqual(s.entries(self.path), [])

    def test_a_clean_clone_goes(self):
        git = ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C", self.top + "/outside"]
        subprocess.run(git + ["init", "-q"], check=True)
        subprocess.run(git + ["add", "."], check=True)
        subprocess.run(git + ["commit", "-qm", "x"], check=True)
        subprocess.run(["git", "clone", "-q", self.top + "/outside", self.path + "/clone"], check=True)
        s.main(["clean"])
        self.assertEqual(s.entries(self.path), [])
        self.assertTrue(os.path.exists(self.outside))

    def test_read_only_folders_go(self):
        self.file(self.path + "/cache/m/f")
        os.chmod(self.path + "/cache/m", 0o500)
        s.main(["clean"])
        self.assertEqual(s.entries(self.path), [])


if __name__ == "__main__":
    unittest.main()
