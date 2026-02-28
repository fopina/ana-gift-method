import { useEffect, useState } from 'preact/hooks';

const STORAGE_KEY = 'gift_google_access_token';
const USER_NAME_KEY = 'gift_google_user_name';

export default function Auth({ onAuthChange }) {
  const [tokenClient, setTokenClient] = useState(null);
  const [accessToken, setAccessToken] = useState(null);
  const [userName, setUserName] = useState('');

  useEffect(() => {
    const storedToken = localStorage.getItem(STORAGE_KEY);
    const storedName = localStorage.getItem(USER_NAME_KEY);

    if (storedToken) {
      setAccessToken(storedToken);
      onAuthChange(storedToken);
    }

    if (storedName) {
      setUserName(storedName);
    }
  }, [onAuthChange]);

  useEffect(() => {
    const init = () => {
      if (!window.google?.accounts?.oauth2) return;

      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
        scope: [
          'https://www.googleapis.com/auth/spreadsheets',
          'https://www.googleapis.com/auth/drive.file',
          'https://www.googleapis.com/auth/userinfo.profile'
        ].join(' '),
        callback: async (tokenResponse) => {
          const token = tokenResponse?.access_token;
          if (!token) return;

          setAccessToken(token);
          localStorage.setItem(STORAGE_KEY, token);
          onAuthChange(token);

          try {
            const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
              headers: { Authorization: `Bearer ${token}` }
            });
            const user = await response.json();
            const name = user?.name || '';
            if (name) {
              setUserName(name);
              localStorage.setItem(USER_NAME_KEY, name);
            }
          } catch (err) {
            console.error('Failed to load user profile', err);
          }
        }
      });

      setTokenClient(client);
    };

    const interval = setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        clearInterval(interval);
        init();
      }
    }, 100);

    return () => clearInterval(interval);
  }, [onAuthChange]);

  const login = () => {
    tokenClient?.requestAccessToken();
  };

  const logout = () => {
    const tokenToRevoke = accessToken;

    setAccessToken(null);
    setUserName('');
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(USER_NAME_KEY);
    onAuthChange(null);

    if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
      window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    }
  };

  if (!accessToken) {
    return (
      <div className="auth-row">
        <span className="auth-note">Not signed in</span>
        <button onClick={login}>Sign in with Google</button>
      </div>
    );
  }

  return (
    <div className="auth-row">
      <span className="auth-user">{userName || 'Signed in'}</span>
      <button onClick={logout}>Logout</button>
    </div>
  );
}
