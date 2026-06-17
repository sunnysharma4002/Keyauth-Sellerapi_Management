const express = require('express');
const fetch = (...args) => import('node-fetch').then(x => x.default(...args));
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'db.json');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const API_BASE = 'https://keyauth.win/api/seller/';

let memoryDb = {};
try {
  if (fs.existsSync(DB_PATH)) {
    memoryDb = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  }
} catch (e) {
  console.error('Failed to load db.json, starting fresh.', e.message);
}

function persist() {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(memoryDb, null, 2));
  } catch (e) {
    console.error('Failed to persist db.json', e.message);
  }
}

const db = {
  get(key) { return memoryDb[key] || null; },
  set(key, value) { memoryDb[key] = value; persist(); },
  delete(key) { delete memoryDb[key]; persist(); }
};

function createResult(success, message, extra = null) {
  const result = { success, message };
  if (extra && typeof extra === 'object') {
    for (const key of Object.keys(extra)) {
      if (key !== 'success' && key !== 'message') {
        result[key] = extra[key];
      }
    }
  }
  return result;
}

async function apiRequest(sellerkey, type, params = '') {
  const url = `${API_BASE}?sellerkey=${encodeURIComponent(sellerkey)}&type=${encodeURIComponent(type)}${params}`;
  try {
    const res = await fetch(url);
    return await res.json();
  } catch (err) {
    return { success: false, message: 'API request failed' };
  }
}

async function apiRequestText(sellerkey, type, params = '') {
  const url = `${API_BASE}?sellerkey=${encodeURIComponent(sellerkey)}&type=${encodeURIComponent(type)}${params}`;
  try {
    const res = await fetch(url);
    return await res.text();
  } catch (err) {
    return JSON.stringify({ success: false, message: 'API request failed' });
  }
}

function getSellerKey(idfrom) {
  return db.get(`token_${idfrom}`) || null;
}

function logCommand(idfrom, commandName, params) {
  const wh_url = db.get(`wh_url_${idfrom}`);
  if (wh_url) {
    const content = `**Web Panel** executed command \`${commandName}\`\n${Object.entries(params).map(([k, v]) => `${k}: ${v}`).join('\n')}`;
    fetch(wh_url, {
      method: 'POST',
      headers: { 'Content-type': 'application/json' },
      body: JSON.stringify({ content })
    }).catch(() => {});
  }
}

app.get('/api/checkseller', (req, res) => {
  const { id } = req.query;
  const sellerkey = getSellerKey(id);
  res.json({ success: true, set: sellerkey !== null });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/setseller', async (req, res) => {
  const { sellerkey, id } = req.query;
  if (!sellerkey || !id) {
    return res.json(createResult(false, 'Missing sellerkey or id'));
  }
  try {
    const json = await (await fetch(`${API_BASE}?sellerkey=${encodeURIComponent(sellerkey)}&type=setseller`)).json();
    if (json.success) {
      db.set(`token_${id}`, sellerkey);
      return res.json(createResult(true, 'Seller Key Successfully Set!'));
    }
    res.json(createResult(false, json.message || 'Invalid seller key'));
  } catch (err) {
    res.json(createResult(false, 'API request failed'));
  }
});

app.get('/api/activate', async (req, res) => {
  const { username, license, password, id } = req.query;
  if (!username || !license || !password || !id) {
    return res.json(createResult(false, 'Missing required parameters'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  let text;
  try {
    text = await apiRequestText(sellerkey, 'activate', `&user=${encodeURIComponent(username)}&key=${encodeURIComponent(license)}&pass=${encodeURIComponent(password)}&format=text`);
    const parsed = JSON.parse(text);
    if (parsed.success) {
      logCommand(id, 'activate', { username, license });
      res.json(createResult(true, 'License Successfully Activated!', { license }));
    } else {
      res.json(createResult(false, parsed.message || 'Activation failed'));
    }
  } catch (err) {
    res.json(createResult(false, text || 'Activation failed'));
  }
});

app.get('/api/add', async (req, res) => {
  const { expiry, level, amount, id, licensemask } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  let license_mask = licensemask || db.get(`licensemask_${id}`) || "XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX";
  let days = expiry, lvl = level, amt = amount;
  if (!days || !amt || !lvl) {
    const saved = db.get(`licenseAdd_${id}`);
    if (saved === null) {
      return res.json(createResult(false, 'No config saved. Provide expiry, level, and amount parameters.'));
    }
    const parsed = JSON.parse(saved);
    days = parsed.days; lvl = parsed.level; amt = parsed.amount;
  }
  if (parseInt(amt) > 20) {
    return res.json(createResult(false, 'You cannot add more than twenty keys at a time.'));
  }
  try {
    const text = await apiRequestText(sellerkey, 'add', `&expiry=${encodeURIComponent(days)}&mask=${encodeURIComponent(license_mask)}&level=${encodeURIComponent(lvl)}&amount=${encodeURIComponent(amt)}&format=text`);
    if (!text.includes('"message"')) {
      db.set(`licenseAdd_${id}`, `{ "days": ${days}, "level": ${lvl}, "amount": ${amt}}`);
      logCommand(id, 'add', { expiry: days, level: lvl, amount: amt });
      res.json(createResult(true, text.trim()));
    } else {
      const json = JSON.parse(text);
      res.json(createResult(false, json.message || 'Failed to add license'));
    }
  } catch (err) {
    res.json(createResult(false, 'API request failed'));
  }
});

app.get('/api/del', async (req, res) => {
  const { license, id } = req.query;
  if (!license || !id) {
    return res.json(createResult(false, 'Missing license or id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'del', `&key=${encodeURIComponent(license)}&format=json`);
  if (json.success) {
    logCommand(id, 'del', { license });
    res.json(createResult(true, json.message, { key: license }));
  } else {
    res.json(createResult(false, json.message || 'Failed to delete key'));
  }
});

app.get('/api/deluser', async (req, res) => {
  const { username, id } = req.query;
  if (!username || !id) {
    return res.json(createResult(false, 'Missing username or id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'deluser', `&user=${encodeURIComponent(username)}`);
  if (json.success) {
    logCommand(id, 'deluser', { username });
    res.json(createResult(true, json.message));
  } else {
    res.json(createResult(false, json.message || 'Failed to delete user'));
  }
});

app.get('/api/extend', async (req, res) => {
  const { username, subname, expiry, id } = req.query;
  if (!username || !subname || !expiry || !id) {
    return res.json(createResult(false, 'Missing required parameters'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'extend', `&user=${encodeURIComponent(username)}&sub=${encodeURIComponent(subname)}&expiry=${encodeURIComponent(expiry)}`);
  if (json.success) {
    logCommand(id, 'extend', { username, subname, expiry });
    res.json(createResult(true, json.message, { user: username }));
  } else {
    res.json(createResult(false, json.message || 'Failed to extend user'));
  }
});

app.get('/api/banuser', async (req, res) => {
  const { user, reason, id } = req.query;
  if (!user || !reason || !id) {
    return res.json(createResult(false, 'Missing required parameters'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'banuser', `&user=${encodeURIComponent(user)}&reason=${encodeURIComponent(reason)}`);
  if (json.success) {
    logCommand(id, 'banuser', { user, reason });
    res.json(createResult(true, json.message));
  } else {
    res.json(createResult(false, json.message || 'Failed to ban user'));
  }
});

app.get('/api/unbanuser', async (req, res) => {
  const { user, id } = req.query;
  if (!user || !id) {
    return res.json(createResult(false, 'Missing required parameters'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'unbanuser', `&user=${encodeURIComponent(user)}`);
  if (json.success) {
    logCommand(id, 'unbanuser', { user });
    res.json(createResult(true, json.message));
  } else {
    res.json(createResult(false, json.message || 'Failed to unban user'));
  }
});

app.get('/api/setlog', (req, res) => {
  const { webhook, id } = req.query;
  if (!webhook || !id) {
    return res.json(createResult(false, 'Missing webhook or id parameter'));
  }
  db.set(`wh_url_${id}`, webhook);
  res.json(createResult(true, 'Discord webhook successfully set for logging!'));
});

app.get('/api/getlog', (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const webhook = db.get(`wh_url_${id}`);
  res.json(createResult(true, webhook ? 'Current webhook' : 'No webhook set', { webhook: webhook || null }));
});

app.get('/api/getuser', async (req, res) => {
  const { user, id } = req.query;
  if (!user || !id) {
    return res.json(createResult(false, 'Missing user or id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }

  let json = await apiRequest(sellerkey, 'userdata', `&user=${encodeURIComponent(user)}`);
  if (json.success) {
    logCommand(id, 'fetchuser', { user });
    return res.json(createResult(true, 'User found', json));
  }

  const all = await apiRequest(sellerkey, 'fetchallusers');
  if (all.success && Array.isArray(all.users)) {
    const match = all.users.find(u => u.username === user || u.user === user);
    if (match) {
      logCommand(id, 'fetchuser', { user });
      return res.json(createResult(true, 'User found', match));
    }
    return res.json(createResult(false, `User "${user}" not found among ${all.users.length} users`));
  }

  res.json(createResult(false, all.message || json.message || 'User not found'));
});

app.get('/api/allusers', async (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'fetchallusers');
  if (json.success) {
    logCommand(id, 'fetchallusers', {});
    res.json(createResult(true, 'Users retrieved', json));
  } else {
    res.json(createResult(false, json.message || 'Failed to get users'));
  }
});

app.get('/api/allkeys', async (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'fetchallkeys', '&format=json');
  if (json.success) {
    logCommand(id, 'fetchallkeys', {});
    res.json(createResult(true, 'Keys retrieved', json));
  } else {
    res.json(createResult(false, json.message || 'Failed to get keys'));
  }
});

app.get('/api/team', async (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'fetchteam');
  if (json.success) {
    logCommand(id, 'fetchteam', {});
    res.json(createResult(true, 'Team retrieved', json));
  } else {
    res.json(createResult(false, json.message || 'Failed to get team'));
  }
});

app.get('/api/teammember', async (req, res) => {
  const { username, id } = req.query;
  if (!username || !id) {
    return res.json(createResult(false, 'Missing username or id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'fetchteammember', `&username=${encodeURIComponent(username)}`);
  if (json.success) {
    logCommand(id, 'fetchteammember', { username });
    res.json(createResult(true, 'Member found', json));
  } else {
    res.json(createResult(false, json.message || 'Member not found'));
  }
});

app.get('/api/teamdetail', async (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.json(createResult(false, 'Missing id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const team = await apiRequest(sellerkey, 'fetchteam');
  if (!team.success) {
    return res.json(createResult(false, team.message || 'Failed to get team'));
  }
  const all = [...(team.resellers || []), ...(team.managers || [])];
  const detailed = [];
  for (const member of all) {
    const info = await apiRequest(sellerkey, 'fetchteammember', `&username=${encodeURIComponent(member.username)}`);
    if (info.success) {
      const { success, message, ...rest } = info;
      detailed.push(rest);
    } else {
      detailed.push({ username: member.username, error: info.message });
    }
  }
  res.json(createResult(true, 'Team details retrieved', {
    total: detailed.length,
    members: detailed
  }));
});

app.get('/api/invalidatehw', async (req, res) => {
  const { user, id } = req.query;
  if (!user || !id) {
    return res.json(createResult(false, 'Missing user or id parameter'));
  }
  const sellerkey = getSellerKey(id);
  if (!sellerkey) {
    return res.json(createResult(false, 'SellerKey has not been set! Use /setseller first.'));
  }
  const json = await apiRequest(sellerkey, 'resetuser', `&user=${encodeURIComponent(user)}`);
  if (json.success) {
    logCommand(id, 'resetuser', { user });
    res.json(createResult(true, json.message));
  } else {
    res.json(createResult(false, json.message || 'Failed to invalidate HWID'));
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
