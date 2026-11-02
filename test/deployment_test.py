import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('release', Path(__file__).resolve().parents[1] / 'deploy/remote-release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class DeploymentTest(unittest.TestCase):
    def test_patch_only_the_game_service_and_preserve_the_data_and_access_code(self):
        old = '''services:
  other:
    image: other:1
    environment:
      PRIVATE_SETTING: retained
  acquire:
    image: acquire:old
    environment:
      PUBLIC_URL: https://acquire.omnibbfb.top
      SITE_ACCESS_CODE: retained-code
    volumes:
      - ./acquire/data:/app/data
  nginx:
    image: nginx:latest
networks:
  nginx_net:
'''
        new = release.update_compose(old, 'board-games:0123456789ab')
        self.assertEqual(new, old.replace('image: acquire:old', 'image: board-games:0123456789ab').replace('PUBLIC_URL: https://acquire.omnibbfb.top', 'PUBLIC_URL: https://bg.omnibbfb.top'))

    def test_refuse_ambiguous_or_missing_service_settings(self):
        for source in ['services:\n  another:\n    image: other:1\n', 'services:\n  acquire:\n    image: old:1\n', 'services:\n  acquire:\n    image: old:1\n    image: old:2\n    environment:\n      PUBLIC_URL: old\n']:
            with self.assertRaises(ValueError):
                release.update_compose(source, 'board-games:0123456789ab')

    def test_ci_accepts_only_the_repository_digest(self):
        good = release.REGISTRY_IMAGE + '@sha256:' + 'a' * 64
        self.assertTrue(release.valid_image(good, True))
        for bad in ['nginx:latest', release.REGISTRY_IMAGE + ':latest', good + ';id', good.replace('omnibbfb', 'someone'), 'board-games:0123456789ab']:
            self.assertFalse(release.valid_image(bad, True))
        self.assertTrue(release.valid_image('board-games:0123456789ab', False))

    def test_live_wal_database_snapshot_is_consistent_and_independent(self):
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / 'live.sqlite'
            backup = Path(directory) / 'backup.sqlite'
            with sqlite3.connect(database) as db:
                db.execute('PRAGMA journal_mode=WAL')
                db.execute('CREATE TABLE facts(value TEXT)')
                db.execute("INSERT INTO facts VALUES('before')")
                db.commit()
                release.snapshot(database, backup)
                db.execute("INSERT INTO facts VALUES('after')")
                db.commit()
            with sqlite3.connect(backup) as db:
                self.assertEqual(db.execute('PRAGMA journal_mode').fetchone()[0], 'delete')
                self.assertEqual(db.execute('SELECT value FROM facts').fetchall(), [('before',)])
                self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            self.assertEqual(backup.stat().st_mode & 0o777, 0o600)


if __name__ == '__main__':
    unittest.main()
