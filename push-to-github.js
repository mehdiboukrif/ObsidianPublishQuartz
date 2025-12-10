import { Octokit } from '@octokit/rest'
import fs from 'fs'
import path from 'path'

let connectionSettings;

async function getAccessToken() {
  if (connectionSettings && connectionSettings.settings.expires_at && new Date(connectionSettings.settings.expires_at).getTime() > Date.now()) {
    return connectionSettings.settings.access_token;
  }
  
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!xReplitToken) {
    throw new Error('X_REPLIT_TOKEN not found');
  }

  connectionSettings = await fetch(
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=github',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  const accessToken = connectionSettings?.settings?.access_token || connectionSettings.settings?.oauth?.credentials?.access_token;

  if (!connectionSettings || !accessToken) {
    throw new Error('GitHub not connected');
  }
  return accessToken;
}

async function getUncachableGitHubClient() {
  const accessToken = await getAccessToken();
  return new Octokit({ auth: accessToken });
}

function getAllFiles(dir, baseDir = dir) {
  const files = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(baseDir, fullPath);
    
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'public' || 
        entry.name === '.cache' || entry.name.endsWith('.log') || 
        entry.name === 'create-repo.js' || entry.name === 'push-to-github.js') {
      continue;
    }
    
    if (entry.isDirectory()) {
      files.push(...getAllFiles(fullPath, baseDir));
    } else {
      files.push(relativePath);
    }
  }
  
  return files;
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function uploadFile(octokit, owner, repo, filePath, existingFiles) {
  const content = fs.readFileSync(filePath);
  const base64Content = content.toString('base64');
  
  const params = {
    owner,
    repo,
    path: filePath,
    message: `Add ${filePath}`,
    content: base64Content,
  };
  
  if (existingFiles.has(filePath)) {
    const existing = await octokit.rest.repos.getContent({ owner, repo, path: filePath });
    params.sha = existing.data.sha;
    params.message = `Update ${filePath}`;
  }
  
  await octokit.rest.repos.createOrUpdateFileContents(params);
}

async function main() {
  try {
    const octokit = await getUncachableGitHubClient();
    const user = await octokit.rest.users.getAuthenticated();
    const owner = user.data.login;
    const repo = 'quartz-garden';
    
    console.log(`Connected as: ${owner}`);
    console.log(`Pushing to: ${owner}/${repo}`);
    
    let existingFiles = new Set();
    try {
      const contents = await octokit.rest.repos.getContent({ owner, repo, path: '' });
      if (Array.isArray(contents.data)) {
        contents.data.forEach(f => existingFiles.add(f.path));
      }
    } catch (e) {
    }
    
    const files = getAllFiles('.');
    console.log(`Found ${files.length} files to upload`);
    console.log('Uploading files (this takes a few minutes)...\n');
    
    let uploaded = 0;
    let failed = 0;
    const batchSize = 5;
    
    for (let i = 0; i < files.length; i += batchSize) {
      const batch = files.slice(i, i + batchSize);
      
      const promises = batch.map(async (filePath) => {
        try {
          await uploadFile(octokit, owner, repo, filePath, existingFiles);
          return { success: true, file: filePath };
        } catch (e) {
          return { success: false, file: filePath, error: e.message };
        }
      });
      
      const results = await Promise.all(promises);
      
      for (const r of results) {
        if (r.success) {
          uploaded++;
        } else {
          failed++;
          console.log(`Failed: ${r.file} - ${r.error}`);
        }
      }
      
      console.log(`Progress: ${uploaded + failed}/${files.length} (${uploaded} uploaded, ${failed} failed)`);
      
      await sleep(100);
    }
    
    console.log(`\n✓ Upload complete: ${uploaded} files uploaded, ${failed} failed`);
    console.log(`View repo: https://github.com/${owner}/${repo}`);
    console.log(`GitHub Pages: https://${owner}.github.io/${repo}`);
    console.log('\nNext: Settings > Pages > Source: GitHub Actions');
    
  } catch (error) {
    console.error('Error:', error.message);
  }
}

main();
