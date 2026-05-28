import { Devvit } from '@devvit/public-api';

// 1. ADD SECRET FOR DISCORD WEBHOOK
Devvit.addSettings([
  {
    name: 'discord_webhook_url',
    label: 'Discord Webhook URL',
    type: 'string',
    isSecret: true,
  },
]);

// 2. THE WEEKLY SCHEDULE (Replaces config.json)
const weeklySchedule: Record<string, { subreddits: string[], threshold: number, allowed_tags?: string[] }> = {
  "Monday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Tuesday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Wednesday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Thursday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Friday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Saturday": { subreddits: ["funny", "memes"], threshold: 5000 },
  "Sunday": { subreddits: ["funny", "memes"], threshold: 5000 },
};

// 3. THE AUTOMATED HARVEST ENGINE
Devvit.addSchedulerJob({
  name: 'harvest-reddit-daily',
  onRun: async (event, context) => {
    // Retrieve webhook securely
    const webhookUrl = await context.settings.get('discord_webhook_url') as string;
    if (!webhookUrl) {
      console.error("Missing Discord Webhook URL in App Settings.");
      return;
    }

    // Calculate current day in IST (UTC + 5:30)
    const now = new Date();
    const istTime = new Date(now.getTime() + (5 * 60 + 30) * 60000);
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDay = days[istTime.getUTCDay()];

    const todayConfig = weeklySchedule[currentDay];
    if (!todayConfig || todayConfig.subreddits.length === 0) {
      console.log(`No subreddits configured for ${currentDay}.`);
      return;
    }

    const { subreddits, threshold, allowed_tags = [] } = todayConfig;

    // Send initialization ping to Discord
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: `**Starting Devvit Harvest for ${currentDay} (IST)**\n **Targeting:** ${subreddits.map(s => `r/${s}`).join(', ')}\n**Threshold:** \`${threshold}\` upvotes`
      })
    });

    let totalAssets = 0;

    // Loop through subreddits using native Devvit Reddit API
    for (const sub of subreddits) {
      console.log(`Fetching top posts for r/${sub}...`);
      
      try {
        const posts = await context.reddit.getTopPosts({
          subredditName: sub,
          timeframe: 'week',
          limit: 30
        }).all();

        const validEmbeds = [];

        for (const post of posts) {
          // Filter by Score
          if (post.score < threshold) continue;

          // Filter by Tags/Flair
          if (allowed_tags.length > 0) {
            const flair = post.flair?.text?.toLowerCase() || "";
            const matches = allowed_tags.some(tag => flair.includes(tag.toLowerCase()));
            if (!matches) continue;
          }

          // Filter for standard image formats natively
          const url = post.url;
          if (!url || !url.match(/\.(jpeg|jpg|gif|png)$/i)) continue;

          // Build a beautiful Discord Rich Embed instead of editing the image bytes
          validEmbeds.push({
            title: post.title.substring(0, 250), // Discord title char limit
            url: `https://reddit.com${post.permalink}`,
            color: 0xff4500, // Official Reddit Orange
            author: { name: `r/${sub} • ${post.score} Upvotes` },
            image: { url: url },
            footer: { text: post.body ? post.body.substring(0, 100) + '...' : '' }
          });
          
          totalAssets++;
        }

        // Discord limits webhooks to 10 embeds per message, so we batch them
        for (let i = 0; i < validEmbeds.length; i += 10) {
          const batch = validEmbeds.slice(i, i + 10);
          await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ embeds: batch })
          });
          await new Promise(r => setTimeout(r, 1500)); // Brief pause for Discord's API
        }

      } catch (error) {
        console.error(`Network error on r/${sub}:`, error);
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: `❌ **Alert:** Devvit failed to pull from \`r/${sub}\` today.` })
        });
      }
    }

    if (totalAssets === 0) {
      await fetch(webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `No posts met the criteria today.` }) });
    } else {
      await fetch(webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `Delivery finished! Exported ${totalAssets} assets.` }) });
    }
  }
});

// 4. INSTALLATION MENU BUTTONS
Devvit.addMenuItem({
  label: 'Install: Schedule Daily Harvest (Midnight IST)',
  location: 'subreddit',
  onPress: async (event, context) => {
    // Cron string for 18:30 UTC = Midnight IST
    await context.scheduler.schedule('harvest-reddit-daily', '30 18 * * *');
    context.ui.showToast('Daily harvest scheduled!');
  },
});

Devvit.addMenuItem({
  label: 'Debug: Run Harvest Now',
  location: 'subreddit',
  onPress: async (event, context) => {
    await context.scheduler.schedule('harvest-reddit-daily', new Date());
    context.ui.showToast('Manual harvest triggered! Check Discord.');
  },
});

export default Devvit;