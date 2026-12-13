
import 'dotenv/config';
import {
  initializeApp as initializeFirebaseAdmin,
  cert as firebaseCert,
  getApps as getFirebaseAdminApps,
} from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from './db.js';

const app = express();
const server = createServer(app);
const PORT = Number(process.env.PORT || 3001);
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.error('JWT_SECRET is required in production');
  process.exit(1);
}

const secret = JWT_SECRET || 'dev-only-change-me-before-deploying';

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN?.split(',') || [
      'http://localhost:5173',
    ],
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// Render and other hosting platforms use this endpoint for health checks.
app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, service: 'quizme-api' });
});
app.use(morgan('tiny'));

app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use(
  '/api/ai',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 12,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'text/plain',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ].includes(file.mimetype);

    cb(
      ok
        ? null
        : new Error(
            'Unsupported file type. Use JPG, PNG, WEBP, TXT, PDF or DOCX.'
          ),
      ok
    );
  },
});

function getAdminAuth() {
  // Keep the service-account JSON in the server-only .env file.
  // Never expose this value to the Vite client.
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!raw) return null;

  try {
    const serviceAccount = JSON.parse(raw);

    if (!getFirebaseAdminApps().length) {
      initializeFirebaseAdmin({
        credential: firebaseCert(serviceAccount),
      });
    }

    return getFirebaseAdminAuth();
  } catch {
    console.error(
      'Firebase Admin configuration is invalid. Check FIREBASE_SERVICE_ACCOUNT_JSON.'
    );
    return null;
  }
}

async function auth(req, res, next) {
  const header = req.headers.authorization || '';

  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Please sign in to continue.',
    });
  }

  const token = header.slice(7);

  try {
    const adminAuth = getAdminAuth();

    if (adminAuth) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);

        req.user = {
          id: decoded.uid,
          uid: decoded.uid,
          email: decoded.email || '',
          name:
            decoded.name ||
            decoded.email?.split('@')[0] ||
            'Student',
        };

        return next();
      } catch {
        // Allow legacy JWT tokens from older local accounts.
      }
    }

    req.user = jwt.verify(token, secret);
    return next();
  } catch {
    return res.status(401).json({
      error:
        'Your session expired or could not be verified. Please sign in again.',
    });
  }
}

const tokenFor = (user) =>
  jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name,
    },
    secret,
    { expiresIn: '7d' }
  );

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'Quizme API',
    aiConfigured: Boolean(process.env.NVIDIA_API_KEY),
  });
});

// Register an email/password account
app.post('/api/auth/register', async (req, res) => {
  try {
    let { email, password, name } = req.body || {};

    email = String(email || '').trim().toLowerCase();
    name = String(name || '').trim();

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({
        error: 'Enter a valid email address.',
      });
    }

    if (name.length < 2 || name.length > 50) {
      return res.status(400).json({
        error: 'Name must be between 2 and 50 characters.',
      });
    }

    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: 'Password must be 8–128 characters.',
      });
    }

    const hash = await bcrypt.hash(password, 12);

    const info = db
      .prepare(
        'INSERT INTO users(email,name,password_hash,created_at) VALUES(?,?,?,?)'
      )
      .run(email, name, hash, Date.now());

    const user = {
      id: Number(info.lastInsertRowid),
      email,
      name,
    };

    res.status(201).json({
      token: tokenFor(user),
      user,
    });
  } catch (error) {
    res
      .status(error.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 409 : 500)
      .json({
        error:
          error.code === 'SQLITE_CONSTRAINT_UNIQUE'
            ? 'An account with that email already exists.'
            : 'Could not create account.',
      });
  }
});

// Log in with an email/password account
app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const userRow = db
    .prepare('SELECT * FROM users WHERE email=?')
    .get(email);

  if (
    !userRow ||
    !(await bcrypt.compare(password, userRow.password_hash))
  ) {
    return res.status(401).json({
      error: 'Email or password is incorrect.',
    });
  }

  const user = {
    id: userRow.id,
    email: userRow.email,
    name: userRow.name,
  };

  res.json({
    token: tokenFor(user),
    user,
  });
});

app.get('/api/auth/me', auth, (req, res) => {
  res.json({ user: req.user });
});

// Get the signed-in user's study sets
app.get('/api/sets', auth, (req, res) => {
  const rows = db
    .prepare(
      'SELECT * FROM study_sets WHERE user_id=? ORDER BY updated_at DESC'
    )
    .all(req.user.id);

  res.json({
    sets: rows.map((row) => ({
      ...row,
      cards: JSON.parse(row.cards_json),
      cards_json: undefined,
    })),
  });
});

// Create or update a study set
app.post('/api/sets', auth, (req, res) => {
  const {
    id = randomUUID(),
    title,
    description = '',
    cards = [],
  } = req.body || {};

  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 120 ||
    !Array.isArray(cards) ||
    cards.length > 500
  ) {
    return res.status(400).json({
      error: 'Add a title and no more than 500 cards.',
    });
  }

  const safeCards = cards
    .filter(
      (card) =>
        typeof card.term === 'string' &&
        typeof card.definition === 'string'
    )
    .map((card) => ({
      id: String(card.id || randomUUID()),
      term: card.term.slice(0, 500),
      definition: card.definition.slice(0, 2000),
      example: String(card.example || '').slice(0, 1000),
      favorite: Boolean(card.favorite),
      known: Boolean(card.known),
      difficult: Boolean(card.difficult),
    }));

  const now = Date.now();

  db.prepare(
    `INSERT INTO study_sets
      (id,user_id,title,description,cards_json,updated_at)
     VALUES(?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       title=excluded.title,
       description=excluded.description,
       cards_json=excluded.cards_json,
       updated_at=excluded.updated_at
     WHERE study_sets.user_id=excluded.user_id`
  ).run(
    id,
    req.user.id,
    title.trim(),
    String(description).slice(0, 2000),
    JSON.stringify(safeCards),
    now
  );

  const row = db
    .prepare('SELECT * FROM study_sets WHERE id=? AND user_id=?')
    .get(id, req.user.id);

  if (!row) {
    return res.status(404).json({
      error: 'Study set not found.',
    });
  }

  res.json({
    ...row,
    cards: JSON.parse(row.cards_json),
    cards_json: undefined,
  });
});

// Delete a study set
app.delete('/api/sets/:id', auth, (req, res) => {
  const result = db
    .prepare('DELETE FROM study_sets WHERE id=? AND user_id=?')
    .run(req.params.id, req.user.id);

  if (!result.changes) {
    return res.status(404).json({
      error: 'Study set not found.',
    });
  }

  res.json({ ok: true });
});

// NVIDIA API helper
async function nvidia(messages, { json = true } = {}) {
  if (!process.env.NVIDIA_API_KEY) {
    throw Object.assign(
      new Error(
        'AI is not configured yet. Add NVIDIA_API_KEY to your server .env file and restart Quizme.'
      ),
      { status: 503 }
    );
  }

  const response = await fetch(
    `${
      process.env.NVIDIA_BASE_URL ||
      'https://integrate.api.nvidia.com/v1'
    }/chat/completions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model:
          process.env.NVIDIA_MODEL ||
          'nvidia/nemotron-3.5-super-vl-120b-a12b',
        messages,
        temperature: 0.35,
        max_tokens: 4000,
        ...(json
          ? { response_format: { type: 'json_object' } }
          : {}),
      }),
    }
  );

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);

    throw Object.assign(
      new Error(
        response.status === 401
          ? 'NVIDIA rejected the API key. Check NVIDIA_API_KEY.'
          : `NVIDIA request failed (${response.status}). ${detail}`
      ),
      { status: response.status === 401 ? 401 : 502 }
    );
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

function parseCards(raw) {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  const parsed = JSON.parse(cleaned);
  const cards = Array.isArray(parsed) ? parsed : parsed.cards;

  if (!Array.isArray(cards)) {
    throw new Error('AI returned no card list. Please try again.');
  }

  return cards
    .filter(
      (card) =>
        card &&
        typeof card.term === 'string' &&
        typeof card.definition === 'string' &&
        card.term.trim() &&
        card.definition.trim()
    )
    .slice(0, 100)
    .map((card) => ({
      id: randomUUID(),
      term: card.term.trim().slice(0, 500),
      definition: card.definition.trim().slice(0, 2000),
      example:
        typeof card.example === 'string'
          ? card.example.slice(0, 1000)
          : '',
    }));
}

// Generate flashcards from text
app.post('/api/ai/generate', auth, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    const title = String(req.body?.title || 'Study set')
      .trim()
      .slice(0, 120);
    const instruction = String(
      req.body?.instruction ||
        'Make useful flashcards from this material.'
    ).slice(0, 1000);

    if (text.length < 5) {
      return res.status(400).json({
        error: 'Paste a little more study material first.',
      });
    }

    if (text.length > 25000) {
      return res.status(413).json({
        error: 'Please keep source text under 25,000 characters.',
      });
    }

    const prompt = `Create accurate educational flashcards using ONLY the supplied source where possible. Return valid JSON with shape {"cards":[{"term":"...","definition":"...","example":"..."}]}. Generate 4-40 cards depending on material, never invent facts, combine duplicates, preserve language/terminology. User instruction: ${instruction}
Title: ${title}
SOURCE:
${text}`;

    let raw = await nvidia([
      {
        role: 'system',
        content:
          'You are Quizme, a careful study-material organizer. Return only valid JSON.',
      },
      { role: 'user', content: prompt },
    ]);

    let cards;

    try {
      cards = parseCards(raw);
    } catch {
      raw = await nvidia([
        {
          role: 'system',
          content:
            'Repair the following into valid JSON shaped as {"cards":[{"term":"","definition":"","example":""}]}. Keep only valid flashcards and do not add facts.',
        },
        { role: 'user', content: raw },
      ]);

      cards = parseCards(raw);
    }

    if (!cards.length) {
      throw new Error(
        'No usable flashcards were found. Try adding clearer source material.'
      );
    }

    res.json({ title, cards });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.message || 'AI generation failed.',
    });
  }
});

// Generate flashcards from an image or supported document
app.post('/api/ai/image', auth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'Choose an image or supported document first.',
      });
    }

    const title = String(req.body?.title || 'Study set').slice(0, 120);
    let content;

    if (req.file.mimetype.startsWith('image/')) {
      const base64 = req.file.buffer.toString('base64');

      const prompt =
        'Read this educational image and extract useful flashcards. Return JSON {"cards":[{"term":"...","definition":"...","example":"..."}]}. Preserve exact spellings and meanings, do not guess illegible text. Aim for 4-40 cards.';

      content = await nvidia([
        {
          role: 'system',
          content:
            'You are an accurate OCR and study-card assistant. Return only JSON.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${req.file.mimetype};base64,${base64}`,
              },
            },
          ],
        },
      ]);
    } else {
      let extracted = '';

      if (req.file.mimetype === 'text/plain') {
        extracted = req.file.buffer.toString('utf8');
      } else if (req.file.mimetype === 'application/pdf') {
        const { default: pdfParse } = await import('pdf-parse').catch(
          () => ({ default: null })
        );

        if (!pdfParse) {
          return res.status(415).json({
            error:
              'PDF text extraction is not installed. Please paste the text or upload an image of the page.',
          });
        }

        extracted = (await pdfParse(req.file.buffer)).text;
      } else {
        return res.status(415).json({
          error:
            'This document format needs text extraction support. Please paste its text or upload a page image.',
        });
      }

      if (extracted.length > 25000) {
        extracted = extracted.slice(0, 25000);
      }

      content = await nvidia([
        {
          role: 'system',
          content:
            'You are Quizme. Return only JSON flashcards, based on supplied text.',
        },
        {
          role: 'user',
          content: `Extract educational content into JSON {"cards":[{"term":"...","definition":"...","example":"..."}]}.
${extracted}`,
        },
      ]);
    }

    const cards = parseCards(content);

    if (!cards.length) {
      throw new Error(
        'No usable cards found. Try a clearer image or paste the text.'
      );
    }

    res.json({ title, cards });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.message || 'Could not process this file.',
    });
  }
});

// AI tutor
app.post('/api/ai/assistant', auth, async (req, res) => {
  try {
    const question = String(req.body?.question || '').slice(0, 1500);
    const cards = Array.isArray(req.body?.cards)
      ? req.body.cards.slice(0, 100)
      : [];

    if (!question.trim()) {
      return res.status(400).json({
        error: 'Type a question first.',
      });
    }

    const answer = await nvidia(
      [
        {
          role: 'system',
          content:
            'You are Quizme AI, a friendly educational tutor. Explain clearly, stay grounded in the supplied study material, and say when it does not contain enough information.',
        },
        {
          role: 'user',
          content: `STUDY MATERIAL:
${cards
  .map(
    (card) =>
      `${String(card.term).slice(0, 300)} — ${String(
        card.definition
      ).slice(0, 600)}`
  )
  .join('\n')}

Student asks: ${question}`,
        },
      ],
      { json: false }
    );

    res.json({ answer });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.message || 'Assistant request failed.',
    });
  }
});

// Live games: rooms are stored in memory on this server.
const wss = new WebSocketServer({ noServer: true });
const rooms = new Map();
const clients = new Map();

server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/live')) {
    return socket.destroy();
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

function broadcast(room, type, extra = {}) {
  const remainingSeconds = room.endsAt
    ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000))
    : null;

  const playerStats = [...room.players.values()].map((player) => {
    const answers = player.answers.filter(Boolean);
    return {
      id: player.id,
      nickname: player.nickname,
      score: player.score,
      correct: player.correct,
      totalAnswered: answers.length,
      accuracy: answers.length ? Math.round((player.correct / answers.length) * 100) : 0,
      answers,
    };
  });
  const questionStats = room.questions.map((question, index) => {
    const stats = room.questionStats[index];
    return {
      prompt: question.prompt,
      answeredCount: stats.answered,
      correctCount: stats.correct,
      accuracy: stats.answered ? Math.round((stats.correct / stats.answered) * 100) : 0,
    };
  });
  const answeredTotal = questionStats.reduce((total, question) => total + question.answeredCount, 0);
  const correctTotal = questionStats.reduce((total, question) => total + question.correctCount, 0);

  const payload = {
    type,
    ...extra,
    room: {
      pin: room.pin,
      setTitle: room.setTitle,
      createdAt: room.createdAt,
      status: room.status,
      questionIndex: room.questionIndex,
      durationMinutes: room.durationMinutes,
      endsAt: room.endsAt || null,
      remainingSeconds,
      questions: room.questions.map((question) => ({ prompt: question.prompt, choices: question.choices })),
      questionStats,
      players: [...room.players.values()].map((player) => ({
        id: player.id,
        nickname: player.nickname,
        score: player.score,
        connected: player.connected,
        answer: player.answer !== null,
      })),
      leaderboard: [...room.players.values()]
        .sort((a, b) => b.score - a.score)
        .map((player) => ({
          nickname: player.nickname,
          score: player.score,
        })),
    },
  };

  for (const player of room.players.values()) {
    if (player.ws?.readyState === 1) {
      player.ws.send(JSON.stringify({
        ...payload,
        playerResult: type === 'finished' ? playerStats.find((item) => item.id === player.id) : undefined,
      }));
    }
  }

  if (room.hostWs?.readyState === 1) {
    room.hostWs.send(JSON.stringify({
      ...payload,
      hostStats: {
        players: playerStats,
        questions: questionStats,
        answeredTotal,
        correctTotal,
        classAccuracy: answeredTotal ? Math.round((correctTotal / answeredTotal) * 100) : 0,
      },
    }));
  }
}

function send(ws, type, data = {}) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify({ type, ...data }));
  }
}

function getRoom(pin) {
  const room = rooms.get(String(pin));

  if (!room || Date.now() - room.lastActive > 45 * 60 * 1000) {
    if (room) rooms.delete(String(pin));
    return null;
  }

  room.lastActive = Date.now();
  return room;
}

function cleanupRoom(room) {
  clearTimeout(room.cleanupTimer);

  room.cleanupTimer = setTimeout(() => {
    if (Date.now() - room.lastActive > 45 * 60 * 1000) {
      rooms.delete(room.pin);
    }
  }, 45 * 60 * 1000);
}

function advanceRoomQuestion(room) {
  if (room.status !== 'playing') return;
  if ((room.endsAt && Date.now() >= room.endsAt) || room.questionIndex + 1 >= room.questions.length) {
    room.status = 'finished';
    broadcast(room, 'finished');
    cleanupRoom(room);
    return;
  }
  room.questionIndex++;
  for (const player of room.players.values()) {
    player.answer = null;
    player.chestReady = false;
  }
  room.questionStarted = Date.now();
  broadcast(room, 'question', {
    question: room.questions[room.questionIndex],
    index: room.questionIndex,
    total: room.questions.length,
  });
}

wss.on('connection', (ws) => {
  const client = {
    role: null,
    room: null,
    playerId: null,
  };

  clients.set(ws, client);

  ws.on('message', (buffer) => {
    try {
      const message = JSON.parse(buffer.toString());

      if (!message || typeof message.type !== 'string') return;

      // Host creates a game and chooses its duration.
      if (message.type === 'host') {
        if (
          !Array.isArray(message.questions) ||
          !message.questions.length
        ) {
          return send(ws, 'error', {
            message: 'Add questions before hosting.',
          });
        }

        const durationMinutes = Number(message.durationMinutes || 15);

        if (
          !Number.isFinite(durationMinutes) ||
          durationMinutes < 1 ||
          durationMinutes > 180
        ) {
          return send(ws, 'error', {
            message: 'Game duration must be between 1 and 180 minutes.',
          });
        }

        let pin;

        do {
          pin = String(randomInt(100000, 1000000));
        } while (rooms.has(pin));

        const questions = message.questions
          .slice(0, 50)
          .map((question) => ({
            prompt: String(question.prompt || '').slice(0, 500),
            choices: Array.isArray(question.choices)
              ? question.choices
                  .slice(0, 4)
                  .map((choice) => String(choice).slice(0, 300))
              : [],
            correctIndex: Math.max(
              0,
              Math.min(3, Number(question.correctIndex) || 0)
            ),
          }))
          .filter(
            (question) =>
              question.prompt && question.choices.length === 4
          );

        if (!questions.length) {
          return send(ws, 'error', {
            message: 'Questions must have four answer choices.',
          });
        }

        const room = {
          pin,
          setTitle: String(message.setTitle || 'Live game').slice(0, 120),
          createdAt: Date.now(),
          status: 'lobby',
          questions,
          questionStats: questions.map(() => ({ answered: 0, correct: 0 })),
          questionIndex: -1,
          players: new Map(),
          hostWs: ws,
          lastActive: Date.now(),
          durationMinutes: Math.round(durationMinutes),
          endsAt: null,
          questionStarted: null,
          timer: null,
        };

        rooms.set(pin, room);

        client.role = 'host';
        client.room = pin;

        send(ws, 'hosted', {
          pin,
          joinUrl: `${
            process.env.PUBLIC_APP_URL || 'http://localhost:5173'
          }/?join=${pin}`,
        });

        broadcast(room, 'lobby');
        return;
      }

      // A player joins a room by PIN and nickname.
      if (message.type === 'join') {
        const room = getRoom(message.pin);

        if (!room) {
          return send(ws, 'error', {
            message: 'That game code is invalid or has expired.',
          });
        }

        if (!['lobby', 'playing'].includes(room.status)) {
          return send(ws, 'error', {
            message: 'This game is no longer accepting players.',
          });
        }

        if (room.players.size >= 100) {
          return send(ws, 'error', {
            message: 'This game is full.',
          });
        }

        const nickname = String(message.nickname || '')
          .trim()
          .slice(0, 20);

        if (nickname.length < 2) {
          return send(ws, 'error', {
            message: 'Your name must be at least 2 characters.',
          });
        }

        const id = randomUUID();

        const player = {
          id,
          nickname,
          score: 0,
          connected: true,
          ws,
          answer: null,
          correct: 0,
          incorrect: 0,
          totalTime: 0,
          answers: [],
          chestReady: false,
        };

        room.players.set(id, player);

        client.role = 'player';
        client.room = room.pin;
        client.playerId = id;

        send(ws, 'joined', {
          pin: room.pin,
          playerId: id,
        });

        // If the game is already in progress, send the current question.
        if (room.status === 'playing' && room.questionIndex >= 0) {
          const question = room.questions[room.questionIndex];

          send(ws, 'question', {
            question: {
              prompt: question.prompt,
              choices: question.choices,
            },
            index: room.questionIndex,
            total: room.questions.length,
            room: {
              pin: room.pin,
              setTitle: room.setTitle,
              createdAt: room.createdAt,
              status: room.status,
              questionIndex: room.questionIndex,
              durationMinutes: room.durationMinutes,
              endsAt: room.endsAt || null,
              remainingSeconds: room.endsAt
                ? Math.max(
                    0,
                    Math.ceil((room.endsAt - Date.now()) / 1000)
                  )
                : null,
              questions: room.questions.map((item) => ({ prompt: item.prompt, choices: item.choices })),
              questionStats: room.questionStats.map((stats, index) => ({
                prompt: room.questions[index].prompt,
                answeredCount: stats.answered,
                correctCount: stats.correct,
                accuracy: stats.answered ? Math.round((stats.correct / stats.answered) * 100) : 0,
              })),
              players: [...room.players.values()].map((item) => ({
                id: item.id,
                nickname: item.nickname,
                score: item.score,
                connected: item.connected,
                answer: item.answer !== null,
              })),
              leaderboard: [...room.players.values()]
                .sort((a, b) => b.score - a.score)
                .map((item) => ({
                  nickname: item.nickname,
                  score: item.score,
                })),
            },
          });

          broadcast(room, 'scores');
        } else {
          broadcast(room, 'lobby');
        }

        return;
      }

      const room = getRoom(client.room);

      if (!room) {
        return send(ws, 'error', {
          message: 'Your game room is no longer available.',
        });
      }

      // Host-only controls
      if (client.role === 'host') {
        if (message.type === 'start') {
          if (room.status !== 'lobby') return;

          room.status = 'playing';
          room.questionIndex = 0;
          room.questionStarted = Date.now();
          room.endsAt = Date.now() + room.durationMinutes * 60 * 1000;

          broadcast(room, 'question', {
            question: room.questions[0],
            index: 0,
            total: room.questions.length,
          });

          return;
        }

        if (message.type === 'next') {
          if (room.status !== 'playing') return;
          advanceRoomQuestion(room);
          return;
        }

        if (message.type === 'close') {
          broadcast(room, 'closed');
          rooms.delete(room.pin);
          return;
        }
      }

      if (client.role === 'player' && message.type === 'pickChest') {
        const player = room.players.get(client.playerId);
        const chestIndex = Number(message.index);
        if (!player || player.answer === null || !player.answers[room.questionIndex]?.correct || player.chestReady || !Number.isInteger(chestIndex) || chestIndex < 0 || chestIndex > 2) return;
        const prizes = [100, 300, 750].sort(() => Math.random() - 0.5);
        player.score += prizes[chestIndex];
        player.chestReady = true;
        send(ws, 'chestResult', {
          score: player.score,
          rewards: prizes.map((amount, index) => ({
            index,
            picked: index === chestIndex,
            result: index === chestIndex ? `You found ${amount} bonus points!` : `${amount} bonus points`,
          })),
        });
        broadcast(room, 'scores');
        return;
      }

      if (client.role === 'player' && message.type === 'continueGame') {
        const player = room.players.get(client.playerId);
        if (!player?.chestReady) return;
        advanceRoomQuestion(room);
        return;
      }

      // Player answers a multiple-choice question.
      if (client.role === 'player' && message.type === 'answer') {
        const player = room.players.get(client.playerId);
        const question = room.questions[room.questionIndex];

        if (
          !player ||
          room.status !== 'playing' ||
          player.answer !== null ||
          !question
        ) {
          return;
        }

        const answer = Number(message.choice);

        if (
          !Number.isInteger(answer) ||
          answer < 0 ||
          answer > 3
        ) {
          return;
        }

        const elapsed = Math.max(0, Date.now() - room.questionStarted);
        const isCorrect = answer === question.correctIndex;

        player.answer = answer;
        player.totalTime += elapsed;
        player.answers[room.questionIndex] = {
          questionIndex: room.questionIndex,
          prompt: question.prompt,
          selectedText: question.choices[answer],
          correctText: question.choices[question.correctIndex],
          correct: isCorrect,
        };
        room.questionStats[room.questionIndex].answered++;

        if (isCorrect) {
          player.correct++;
          room.questionStats[room.questionIndex].correct++;
          player.score +=
            1000 + Math.max(0, Math.round(500 * (1 - elapsed / 20000)));
          send(ws, 'chestOffer', {
            chests: [0, 1, 2].map((id) => ({ id, label: `Chest ${id + 1}` })),
          });
        } else {
          player.incorrect++;
        }

        send(ws, 'answerResult', {
          correct: answer === question.correctIndex,
          correctIndex: question.correctIndex,
          score: player.score,
        });

        broadcast(room, 'scores');
        return;
      }
    } catch {
      send(ws, 'error', {
        message: 'Could not process that game action.',
      });
    }
  });

  ws.on('close', () => {
    const clientInfo = clients.get(ws);
    clients.delete(ws);

    if (!clientInfo?.room) return;

    const room = rooms.get(clientInfo.room);
    if (!room) return;

    if (clientInfo.role === 'host') {
      broadcast(room, 'closed', {
        message: 'The host disconnected. This room has closed.',
      });

      rooms.delete(room.pin);
    } else if (clientInfo.role === 'player') {
      const player = room.players.get(clientInfo.playerId);

      if (player) {
        player.connected = false;
        player.ws = null;

        broadcast(room, 'lobby');

        setTimeout(() => {
          const liveRoom = rooms.get(room.pin);

          if (
            liveRoom &&
            liveRoom.players.get(clientInfo.playerId)?.connected === false
          ) {
            liveRoom.players.delete(clientInfo.playerId);
            broadcast(liveRoom, 'lobby');
          }
        }, 60000);
      }
    }
  });
});

// Update the countdown and end timed games automatically.
setInterval(() => {
  for (const [pin, room] of rooms) {
    if (room.status === 'playing' && room.endsAt) {
      room.lastActive = Date.now();

      if (Date.now() >= room.endsAt) {
        room.status = 'finished';
        broadcast(room, 'finished');
        cleanupRoom(room);
        continue;
      }

      // This broadcast keeps the displayed timer current.
      broadcast(room, 'scores');
    }

    if (Date.now() - room.lastActive > 45 * 60 * 1000) {
      broadcast(room, 'closed', {
        message: 'This room expired due to inactivity.',
      });

      rooms.delete(pin);
    }
  }
}, 1000).unref();

// Centralized request and upload error handling
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(413).json({
      error:
        error.code === 'LIMIT_FILE_SIZE'
          ? 'File must be 8 MB or smaller.'
          : 'Upload failed.',
    });
  }

  if (error) {
    return res.status(400).json({
      error: error.message || 'Request failed.',
    });
  }

  next();
});

// Bind to all interfaces so local network and tunnel access can work.
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Quizme API and live-game server listening on :${PORT}`);
});
