"""Seal property-specific estimates from stdin for the existing private importer.
Input JSON array of [catalog ID, positive amount in local currency, ISO date, source].
No personal data is written to disk. Output only the module containing sealed data.
"""
import base64
import json
import sys
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

PUBLIC_KEY = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA00PRHfFwCeq7IZ3Cqd8DG0+m980nHhtt2KcIlbuc2WizohS+DnMq36r9yGyrn5lzotui/+2ws2xQcwJa5xAoyfgFM/IXK32510wx3lmf1ZJRw1qiB9IVuo0xzKX7puIXanMlAcxSRbrb1LL20e/XZOteycLURbwUbPNemVm9gSYml/sFozNbuXQouWpIr4cXoxZSYbEbDZttGZ5QVe0zPka+3VV0Qlt1YhADH4Cya41aZ9EKb1bQI0yuzUuT6kpLA+a3Y9lT0L1SzPICXLFqzn0NCAjTyZBqH6iQzSvOO0nFKSGU9WfO6XcHf3uML2jDc0t4yO4Wld7YF2iBUDR4A3zjPw6sflXvpfEjX+FfyG83M90sI+3b3suUpkMwTTQyvSjzTNXGjt2JddXU1VLP6mI1ldOEPD9pIbAVZcQ0d18+c+d9hj/7R6H5RG3fuptfzwHGe5HVzwQJ8+/Z5RQJ7v56gjSyUil2uVxyfq275fWYAyI80oNcTohU4bCvWMLJAgMBAAE='
def seal(rows):
    key = serialization.load_der_public_key(base64.b64decode(PUBLIC_KEY))
    data = json.dumps(rows, separators=(',', ':')).encode()
    cipher = key.encrypt(data, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),
                                          algorithm=hashes.SHA256(), label=None))
    return 'export default "' + base64.b64encode(cipher).decode() + '";'

if __name__ == '__main__':
    print(seal(json.load(sys.stdin)))
