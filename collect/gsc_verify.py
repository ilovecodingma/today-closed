import json, sys, os
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
SITE = 'https://today-closed.sung2011103.workers.dev/'
cred = service_account.Credentials.from_service_account_file(os.path.expanduser('~/.gsc_sa.json'), scopes=['https://www.googleapis.com/auth/siteverification', 'https://www.googleapis.com/auth/webmasters'])
s = AuthorizedSession(cred)
mode = sys.argv[1]
body = {'site': {'type': 'SITE', 'identifier': SITE}, 'verificationMethod': 'META'}
if mode == 'token':
    r = s.post('https://www.googleapis.com/siteVerification/v1/token', json=body)
elif mode == 'verify':
    r = s.post('https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=META', json={'site': {'type': 'SITE', 'identifier': SITE}})
print(r.status_code, r.text[:600])
