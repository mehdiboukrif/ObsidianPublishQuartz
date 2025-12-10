import { Octokit } from '@octokit/rest'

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
    throw new Error('X_REPLIT_TOKEN not found for repl/depl');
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

async function main() {
  try {
    const octokit = await getUncachableGitHubClient();
    
    const user = await octokit.rest.users.getAuthenticated();
    console.log(`Connected as: ${user.data.login}`);
    
    const repoName = 'quartz-garden';
    
    console.log(`Creating repository: ${repoName}...`);
    
    const response = await octokit.rest.repos.createForAuthenticatedUser({
      name: repoName,
      description: 'Mon Jardin Numérique - Site Quartz généré depuis Obsidian',
      homepage: `https://${user.data.login}.github.io/${repoName}`,
      private: false,
      auto_init: false,
      has_issues: true,
      has_projects: false,
      has_wiki: false,
    });
    
    console.log(`Repository created successfully!`);
    console.log(`URL: ${response.data.html_url}`);
    console.log(`Clone URL: ${response.data.clone_url}`);
    console.log(`GitHub Pages URL: https://${user.data.login}.github.io/${repoName}`);
    
  } catch (error) {
    if (error.status === 422 && error.message.includes('already exists')) {
      console.log('Repository already exists. Using existing repo.');
    } else {
      console.error('Error:', error.message);
    }
  }
}

main();
