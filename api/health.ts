import fs from 'node:fs';
import path from 'node:path';

interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
}

export default function handler(req: ApiRequest, res: ApiResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  let hasDatabaseId = Boolean((process.env.FIREBASE_DATABASE_ID || '').trim());

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    projectId = parsed.projectId || projectId;
    hasDatabaseId = Boolean(parsed.firestoreDatabaseId || hasDatabaseId);
  }

  res.status(200).json({
    ok: true,
    projectId,
    hasDatabaseId,
  });
}
