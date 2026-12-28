const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token,
  TWILIO_VERIFY_SERVICE_SID: verify, TWILIO_MESSAGING_SERVICE_SID: messaging } = process.env;

export const smsEnabled = !!(account && token && verify && messaging);

async function request(url, fields) {
  const response = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: { authorization: 'Basic ' + Buffer.from(account + ':' + token).toString('base64') },
    body: new URLSearchParams(fields),
  });
  if (!response.ok) throw Error('Text messaging is temporarily unavailable.');
  return response.json();
}

export async function verifyPhone(phone, code) {
  if (!smsEnabled || !/^\+[1-9]\d{7,14}$/.test(phone)) throw Error('Enter a mobile number with its country code.');
  const url = 'https://verify.twilio.com/v2/Services/' + verify;
  if (!code) {
    await request(url + '/Verifications', { To: phone, Channel: 'sms' });
    return false;
  }
  if (!/^\d{4,10}$/.test(code)) throw Error('Enter the code from your text.');
  const result = await request(url + '/VerificationCheck', { To: phone, Code: code });
  if (result.status !== 'approved' || result.to !== phone) throw Error('Check your code and try again.');
  return true;
}

export async function sendRecoveryText(phone, text) {
  await request('https://api.twilio.com/2010-04-01/Accounts/' + account + '/Messages.json', {
    To: phone, MessagingServiceSid: messaging, Body: text + ' Reply STOP to opt out.',
  });
}
