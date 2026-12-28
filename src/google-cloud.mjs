import { IdentityPoolClient } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { createGoogleCloudTokenProvider } from '@portalshq/capability-audio';

export function googleCloudTokenProvider() {
  if (!process.env.VERCEL) return createGoogleCloudTokenProvider();
  const { GOOGLE_WORKLOAD_IDENTITY_PROVIDER: provider, GOOGLE_SERVICE_ACCOUNT_EMAIL: account } = process.env;
  if (!provider || !account) throw Error('Missing Google Cloud workload identity settings.');
  const client = new IdentityPoolClient({
    audience: '//iam.googleapis.com/' + provider,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
      encodeURIComponent(account) + ':generateAccessToken',
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  return async () => {
    const { token } = await client.getAccessToken();
    if (!token) throw Error('Google Cloud returned no access token.');
    return token;
  };
}
