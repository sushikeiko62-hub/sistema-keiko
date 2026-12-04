import importlib.util
import pathlib
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch
import os
spec=importlib.util.spec_from_file_location("backup_v5",pathlib.Path(__file__).with_name("backup_v5.py"))
backup=importlib.util.module_from_spec(spec);spec.loader.exec_module(backup)
class BackupTests(unittest.TestCase):
    def test_requires_config(self):
        with self.assertRaises(RuntimeError):backup.settings({})
    def test_hash_and_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"db";p.write_bytes(b"abc")
            self.assertEqual(backup.digest(p),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
            self.assertIn("  db",backup.manifest(pathlib.Path(d)))
    def test_email_attachment_limit(self):
        env={"BACKUP_FROM":"backup@example.invalid","BACKUP_TO":"owner@example.invalid","BACKUP_EMAIL_MAX_BYTES":"2"}
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"backup.age";p.write_bytes(b"abc")
            with self.assertRaises(RuntimeError):backup.make_message(env,"Backup","Test",p)
            env["BACKUP_EMAIL_MAX_BYTES"]="20"
            msg=backup.make_message(env,"Backup","Test",p)
            self.assertEqual(next(msg.iter_attachments()).get_payload(decode=True),b"abc")
    def test_retention(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);old=root/"keiko-old.tar.gz.age";new=root/"keiko-new.tar.gz.age";other=root/"other.txt"
            for p in (old,new,other):p.write_bytes(b"abc")
            now=datetime.now(timezone.utc);then=(now-timedelta(days=31)).timestamp()
            os.utime(old,(then,then));os.utime(other,(then,then));backup.prune(root,now)
            self.assertFalse(old.exists());self.assertTrue(new.exists());self.assertTrue(other.exists())
if __name__=="__main__":unittest.main()
