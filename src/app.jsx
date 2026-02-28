import { useEffect, useMemo, useState } from 'preact/hooks';
import Auth from './components/auth';
import './app.css';

const gapi = window.gapi;

const CONTACT_HEADERS = ['ContactId', 'Name', 'Notes', 'CreatedAt'];
const GIFT_HEADERS = [
  'GiftId',
  'ContactId',
  'ContactName',
  'Idea',
  'Occasion',
  'Budget',
  'Status',
  'Url',
  'Notes',
  'CreatedAt'
];

function toIsoNow() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function extractSheetId(input) {
  const raw = input.trim();
  if (!raw) return '';

  if (raw.includes('docs.google.com/spreadsheets')) {
    const match = raw.match(/\/d\/([a-zA-Z0-9-_]+)/);
    return match?.[1] || '';
  }

  return raw;
}

async function waitForGapi() {
  await new Promise((resolve) => {
    const interval = setInterval(() => {
      if (window.gapi?.client) {
        clearInterval(interval);
        resolve();
      }
    }, 100);
  });
}

async function ensureSheetsApiReady(accessToken) {
  await waitForGapi();

  const apiKey = import.meta.env.VITE_GOOGLE_API_KEY;
  if (accessToken) {
    gapi.client.setToken({ access_token: accessToken });
  } else if (apiKey) {
    gapi.client.setApiKey(apiKey);
  }

  await gapi.client.load('https://sheets.googleapis.com/$discovery/rest?version=v4');
}

async function ensureSheetExists(spreadsheetId, sheetName) {
  const metadata = await gapi.client.sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(title))'
  });

  const names = (metadata.result.sheets || []).map((s) => s.properties?.title);
  if (names.includes(sheetName)) return;

  await gapi.client.sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    resource: {
      requests: [{ addSheet: { properties: { title: sheetName } } }]
    }
  });
}

async function ensureHeader(spreadsheetId, sheetName, expectedHeaders) {
  await ensureSheetExists(spreadsheetId, sheetName);

  const headerResponse = await gapi.client.sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!1:1`
  });

  const current = headerResponse.result.values?.[0] || [];
  if (current.length >= expectedHeaders.length) {
    const exact = expectedHeaders.every((h, i) => current[i] === h);
    if (exact) return;
  }

  await gapi.client.sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${sheetName}!A1`,
    valueInputOption: 'RAW',
    resource: { values: [expectedHeaders] }
  });
}

export function App() {
  const [accessToken, setAccessToken] = useState(null);
  const [sheetInput, setSheetInput] = useState('');
  const [sheetId, setSheetId] = useState('');
  const [sheetTitle, setSheetTitle] = useState('');

  const [contacts, setContacts] = useState([]);
  const [gifts, setGifts] = useState([]);

  const [newContactName, setNewContactName] = useState('');
  const [newContactNotes, setNewContactNotes] = useState('');

  const [giftContactId, setGiftContactId] = useState('');
  const [giftIdea, setGiftIdea] = useState('');
  const [giftOccasion, setGiftOccasion] = useState('');
  const [giftBudget, setGiftBudget] = useState('');
  const [giftStatus, setGiftStatus] = useState('idea');
  const [giftUrl, setGiftUrl] = useState('');
  const [giftNotes, setGiftNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qsSheetId = params.get('sheet');
    if (qsSheetId) {
      setSheetId(qsSheetId);
      setSheetInput(qsSheetId);
    }
  }, []);

  const contactsById = useMemo(() => {
    return contacts.reduce((acc, c) => {
      acc[c.ContactId] = c;
      return acc;
    }, {});
  }, [contacts]);

  const giftsByContact = useMemo(() => {
    return gifts.reduce((acc, gift) => {
      if (!acc[gift.ContactId]) acc[gift.ContactId] = [];
      acc[gift.ContactId].push(gift);
      return acc;
    }, {});
  }, [gifts]);

  const setSheetInUrl = (id) => {
    const url = new URL(window.location.href);
    if (id) {
      url.searchParams.set('sheet', id);
    } else {
      url.searchParams.delete('sheet');
    }
    window.history.replaceState({}, '', url.toString());
  };

  const loadData = async (id) => {
    setLoading(true);
    setError('');
    setInfo('');

    try {
      await ensureSheetsApiReady(accessToken);

      const metadata = await gapi.client.sheets.spreadsheets.get({
        spreadsheetId: id,
        fields: 'properties.title'
      });
      setSheetTitle(metadata.result.properties?.title || '');

      await ensureHeader(id, 'Contacts', CONTACT_HEADERS);
      await ensureHeader(id, 'Gifts', GIFT_HEADERS);

      const [contactsRes, giftsRes] = await Promise.all([
        gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: id, range: 'Contacts!A:Z' }),
        gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: id, range: 'Gifts!A:Z' })
      ]);

      const contactRows = contactsRes.result.values || [];
      const giftRows = giftsRes.result.values || [];

      const loadedContacts = contactRows.slice(1).map((row) => ({
        ContactId: row[0] || '',
        Name: row[1] || '',
        Notes: row[2] || '',
        CreatedAt: row[3] || ''
      })).filter((row) => row.ContactId && row.Name);

      const loadedGifts = giftRows.slice(1).map((row) => ({
        GiftId: row[0] || '',
        ContactId: row[1] || '',
        ContactName: row[2] || '',
        Idea: row[3] || '',
        Occasion: row[4] || '',
        Budget: row[5] || '',
        Status: row[6] || '',
        Url: row[7] || '',
        Notes: row[8] || '',
        CreatedAt: row[9] || ''
      })).filter((row) => row.GiftId && row.ContactId && row.Idea);

      setContacts(loadedContacts);
      setGifts(loadedGifts);
      setInfo('Sheet loaded.');
    } catch (err) {
      const msg = err.result?.error?.message || err.message || 'Failed to load sheet';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!sheetId) return;
    loadData(sheetId);
  }, [sheetId, accessToken]);

  const handleLoadSheet = (e) => {
    e.preventDefault();
    const id = extractSheetId(sheetInput);
    if (!id) {
      setError('Enter a Google Sheet URL or ID.');
      return;
    }

    setSheetId(id);
    setSheetInUrl(id);
  };

  const addContact = async (e) => {
    e.preventDefault();
    if (!accessToken) {
      setError('Sign in to add contacts.');
      return;
    }

    const name = newContactName.trim();
    if (!name) {
      setError('Contact name is required.');
      return;
    }

    setSaving(true);
    setError('');
    setInfo('');

    try {
      await ensureSheetsApiReady(accessToken);
      const row = [
        makeId('contact'),
        name,
        newContactNotes.trim(),
        toIsoNow()
      ];

      await gapi.client.sheets.spreadsheets.values.append({
        spreadsheetId: sheetId,
        range: 'Contacts!A:D',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        resource: { values: [row] }
      });

      setNewContactName('');
      setNewContactNotes('');
      setInfo('Contact added.');
      await loadData(sheetId);
    } catch (err) {
      setError(err.result?.error?.message || err.message || 'Failed to add contact');
    } finally {
      setSaving(false);
    }
  };

  const addGift = async (e) => {
    e.preventDefault();
    if (!accessToken) {
      setError('Sign in to add gifts.');
      return;
    }

    if (!giftContactId) {
      setError('Choose a contact first.');
      return;
    }

    const idea = giftIdea.trim();
    if (!idea) {
      setError('Gift idea is required.');
      return;
    }

    const contact = contactsById[giftContactId];
    if (!contact) {
      setError('Selected contact not found. Reload sheet.');
      return;
    }

    setSaving(true);
    setError('');
    setInfo('');

    try {
      await ensureSheetsApiReady(accessToken);
      const row = [
        makeId('gift'),
        giftContactId,
        contact.Name,
        idea,
        giftOccasion.trim(),
        giftBudget.trim(),
        giftStatus.trim(),
        giftUrl.trim(),
        giftNotes.trim(),
        toIsoNow()
      ];

      await gapi.client.sheets.spreadsheets.values.append({
        spreadsheetId: sheetId,
        range: 'Gifts!A:J',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        resource: { values: [row] }
      });

      setGiftIdea('');
      setGiftOccasion('');
      setGiftBudget('');
      setGiftStatus('idea');
      setGiftUrl('');
      setGiftNotes('');
      setInfo('Gift added.');
      await loadData(sheetId);
    } catch (err) {
      setError(err.result?.error?.message || err.message || 'Failed to add gift');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <h1>Ana Gift Method</h1>
        <Auth onAuthChange={setAccessToken} />
      </header>

      <main>
        <section className="card">
          <h2>1) Connect Google Sheet</h2>
          <form onSubmit={handleLoadSheet} className="grid">
            <label>
              Sheet URL or ID
              <input
                type="text"
                value={sheetInput}
                onInput={(e) => setSheetInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/... or sheet ID"
              />
            </label>
            <button type="submit" disabled={loading || saving}>Load sheet</button>
          </form>
          {sheetId && (
            <p className="small">
              Active sheet: <code>{sheetId}</code>
              {sheetTitle ? ` (${sheetTitle})` : ''}
            </p>
          )}
          <p className="small">
            Required tabs: <code>Contacts</code> and <code>Gifts</code>. Header rows are created automatically.
          </p>
        </section>

        {error && <div className="notice error">{error}</div>}
        {info && <div className="notice ok">{info}</div>}

        {sheetId && (
          <>
            <section className="card">
              <h2>2) Add Contact</h2>
              <form onSubmit={addContact} className="grid two">
                <label>
                  Name
                  <input
                    type="text"
                    value={newContactName}
                    onInput={(e) => setNewContactName(e.target.value)}
                    placeholder="Ana"
                    required
                  />
                </label>
                <label>
                  Notes
                  <input
                    type="text"
                    value={newContactNotes}
                    onInput={(e) => setNewContactNotes(e.target.value)}
                    placeholder="Likes books and tea"
                  />
                </label>
                <button type="submit" disabled={loading || saving}>Save contact</button>
              </form>
            </section>

            <section className="card">
              <h2>3) Add Gift (choose contact first)</h2>
              <form onSubmit={addGift} className="grid two">
                <label>
                  Contact
                  <select
                    value={giftContactId}
                    onChange={(e) => setGiftContactId(e.target.value)}
                    required
                  >
                    <option value="">Select a contact</option>
                    {contacts.map((contact) => (
                      <option key={contact.ContactId} value={contact.ContactId}>
                        {contact.Name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Gift idea
                  <input
                    type="text"
                    value={giftIdea}
                    onInput={(e) => setGiftIdea(e.target.value)}
                    placeholder="Hardcover book set"
                    required
                  />
                </label>
                <label>
                  Occasion
                  <input
                    type="text"
                    value={giftOccasion}
                    onInput={(e) => setGiftOccasion(e.target.value)}
                    placeholder="Birthday"
                  />
                </label>
                <label>
                  Budget
                  <input
                    type="text"
                    value={giftBudget}
                    onInput={(e) => setGiftBudget(e.target.value)}
                    placeholder="50"
                  />
                </label>
                <label>
                  Status
                  <select value={giftStatus} onChange={(e) => setGiftStatus(e.target.value)}>
                    <option value="idea">idea</option>
                    <option value="planned">planned</option>
                    <option value="bought">bought</option>
                    <option value="wrapped">wrapped</option>
                    <option value="given">given</option>
                  </select>
                </label>
                <label>
                  URL
                  <input
                    type="url"
                    value={giftUrl}
                    onInput={(e) => setGiftUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </label>
                <label className="full">
                  Notes
                  <input
                    type="text"
                    value={giftNotes}
                    onInput={(e) => setGiftNotes(e.target.value)}
                    placeholder="Preferred blue edition"
                  />
                </label>
                <button type="submit" disabled={loading || saving || contacts.length === 0}>Save gift</button>
              </form>
            </section>

            <section className="card">
              <h2>Contacts ({contacts.length})</h2>
              {contacts.length === 0 ? (
                <p className="small">No contacts yet.</p>
              ) : (
                <ul className="items">
                  {contacts.map((contact) => {
                    const count = giftsByContact[contact.ContactId]?.length || 0;
                    return (
                      <li key={contact.ContactId}>
                        <strong>{contact.Name}</strong>
                        <span>{contact.Notes || 'No notes'}</span>
                        <em>{count} gift idea(s)</em>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card">
              <h2>Gifts ({gifts.length})</h2>
              {gifts.length === 0 ? (
                <p className="small">No gift ideas yet.</p>
              ) : (
                <ul className="items">
                  {gifts.map((gift) => (
                    <li key={gift.GiftId}>
                      <strong>{gift.Idea}</strong>
                      <span>{gift.ContactName} - {gift.Occasion || 'No occasion'} - {gift.Status || 'idea'}</span>
                      <em>{gift.Budget ? `Budget ${gift.Budget}` : 'No budget'}</em>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
