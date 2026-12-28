"""Test the upgrade from 0112 to 0113 in a fresh local cluster. Start in web/."""
from pathlib import Path
import os, socket, secrets
import shutil
import subprocess
import tempfile

def main():
    suite = Path('supabase/tests/check-upgrade.sh')
    if not suite.is_file() or not Path('lib/areas.ts').is_file():
        raise SystemExit('Start this script from web/ in a test checkout.')
    tools = ('initdb', 'pg_ctl', 'psql', 'bash')
    missing = [t for t in tools if not shutil.which(t)]
    if missing:
        raise SystemExit('Missing local programs in PATH: ' + ', '.join(missing))
    if os.geteuid() == 0:
        raise SystemExit('Run as a regular local user.')
    with tempfile.TemporaryDirectory(prefix='nf-test-', dir='/tmp') as temp:
        # No inherited connection variables or .psqlrc. Loopback only, with fresh credentials.
        with socket.socket() as probe:
            probe.bind(('127.0.0.1',0))
            port=str(probe.getsockname()[1])
        password=secrets.token_hex(28)
        passfile=Path(temp)/'temporary'
        passfile.write_text(password+'\n')
        passfile.chmod(0o600)
        env = dict(PATH=os.environ['PATH'], HOME=temp, LANG='C', PGHOST='127.0.0.1', PGPORT=port, PGPASSWORD=password,
                   PGUSER='postgres', PGCLIENTENCODING='UTF8', PSQLRC=os.devnull, TMPDIR=temp)
        def run(*args):
            return subprocess.run(args, env=env, check=True)
        data = str(Path(temp) / 'db')
        log = Path(temp) / 'postgres.log'
        run('initdb', '-D', data, '-U', 'postgres', '--encoding=UTF8', '--locale=C.UTF-8',
            '--auth-host=scram-sha-256','--auth-local=reject','--pwfile='+str(passfile))
        ctl = ('pg_ctl', '-D', data, '-w')
        try:
            run(*ctl, '-l', str(log), '-o', f"-c listen_addresses=127.0.0.1 -c unix_socket_directories='' -p {port}", 'start')
            # Verify the throwaway cluster before creating its test database.
            actual = subprocess.check_output(['psql', '-XAt', '-d', 'postgres', '-c', 'show data_directory'],
                                             text=True, env=env).strip()
            if not actual or Path(actual).resolve() != Path(data).resolve():
                raise SystemExit('Unexpected data directory. No tests run.')
            run('bash', str(suite))
        except subprocess.CalledProcessError:
            if log.exists():
                print('\n'.join(log.read_text(errors='replace').splitlines()[-10:]))
            raise
        finally:
            if (Path(data) / 'postmaster.pid').exists():
                run(*ctl, '-m', 'fast', 'stop')

if __name__ == '__main__':
    main()
