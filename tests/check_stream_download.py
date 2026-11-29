"""Regression for authenticated StreamingResponseBody download (standard-library only).
Use a dedicated test account and an existing attachment: TAJ_DOWNLOAD_URL, TAJ_ACCESS_TOKEN.
No credentials are printed. Does not create or modify records.
"""
import os
import urllib.request
import urllib.error
url=os.environ['TAJ_DOWNLOAD_URL'];token=os.environ['TAJ_ACCESS_TOKEN']
with urllib.request.urlopen(urllib.request.Request(url,headers={'Authorization':'Bearer '+token}),timeout=30) as response:
    data=response.read()
    assert response.status==200 and data,'Authenticated stream must finish and contain bytes'
try:
    urllib.request.urlopen(url,timeout=30)
except urllib.error.HTTPError as error:
    assert error.code==401,'Anonymous download must be denied'
else:
    raise AssertionError('Anonymous download unexpectedly permitted')
print('PASS: complete authenticated stream; anonymous request denied')
