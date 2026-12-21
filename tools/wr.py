"""wrangler 를 OAuth 갱신 토큰 회전 없이 실행: cf_token 이 만든 액세스 토큰을 CLOUDFLARE_API_TOKEN 으로 넘긴다."""
import os, sys, subprocess
sys.path.insert(0, os.path.expanduser('~/remote_login'))
import cf_token
acc, tok = cf_token.get()
env = {**os.environ, 'CLOUDFLARE_API_TOKEN': tok, 'CLOUDFLARE_ACCOUNT_ID': acc, 'CUDA_VISIBLE_DEVICES': '-1', 'WRANGLER_SEND_METRICS': 'false'}
cwd = os.environ.get('WR_CWD') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
sys.exit(subprocess.call(['npx', 'wrangler'] + sys.argv[1:], env=env, cwd=cwd, shell=True))
