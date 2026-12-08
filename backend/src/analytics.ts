import { listPlans } from './store.ts';
import type { Metric, PlanWithMeta, Platform } from './types.ts';

export interface Analytics {
  days: number;
  summary: {
    published: number;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    followers: number;
    engagementRate: number;
    avgCompletion: number;
    avgWatchSeconds: number;
  };
  series: { date: string; label: string; views: number; likes: number; count: number }[];
  byPlatform: { platform: Platform; count: number; views: number; likes: number; engagementRate: number; completionRate: number }[];
  byAccount: { accountName: string; platform: string; views: number; likes: number; count: number }[];
  top: { planId: string; projectId: string; title: string; cover: string; platform: Platform; views: number; likes: number; completionRate: number }[];
  upcoming: PlanWithMeta[];
  insights: string[];
}

function metricOf(plan: PlanWithMeta): Metric | null {
  return plan.metric;
}

function dayKey(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export function buildAnalytics(days = 30): Analytics {
  const allPlans = listPlans();
  const published = allPlans.filter((plan) => plan.status === 'published' && plan.metric);
  const now = Date.now();
  const start = new Date(now - (days - 1) * 86400000);
  start.setHours(0, 0, 0, 0);

  const inRange = published.filter((plan) => {
    const at = plan.publishedAt || plan.scheduledAt;
    return new Date(at).getTime() >= start.getTime();
  });

  const sum = (key: keyof Metric) =>
    inRange.reduce((total, plan) => total + Number((plan.metric as any)?.[key] || 0), 0);

  const views = sum('views');
  const likes = sum('likes');
  const comments = sum('comments');
  const shares = sum('shares');
  const saves = sum('saves');
  const followers = sum('followerGain');
  const engagementRate = views ? (likes + comments + shares + saves) / views : 0;
  const avgCompletion = views
    ? inRange.reduce((total, plan) => total + (plan.metric?.completionRate || 0) * (plan.metric?.views || 0), 0) / views
    : 0;
  const avgWatchSeconds = views
    ? inRange.reduce((total, plan) => total + (plan.metric?.avgWatchSeconds || 0) * (plan.metric?.views || 0), 0) / views
    : 0;

  // daily series
  const series: Analytics['series'] = [];
  for (let index = 0; index < days; index++) {
    const date = new Date(start.getTime() + index * 86400000);
    const key = date.toISOString().slice(0, 10);
    const label = `${date.getMonth() + 1}/${date.getDate()}`;
    const dayPlans = inRange.filter((plan) => dayKey(plan.publishedAt || plan.scheduledAt) === key);
    series.push({
      date: key,
      label,
      views: dayPlans.reduce((total, plan) => total + (plan.metric?.views || 0), 0),
      likes: dayPlans.reduce((total, plan) => total + (plan.metric?.likes || 0), 0),
      count: dayPlans.length,
    });
  }

  // platform breakdown
  const platformMap = new Map<string, { count: number; views: number; likes: number; completion: number }>();
  for (const plan of inRange) {
    const current = platformMap.get(plan.platform) || { count: 0, views: 0, likes: 0, completion: 0 };
    current.count += 1;
    current.views += plan.metric?.views || 0;
    current.likes += plan.metric?.likes || 0;
    current.completion += (plan.metric?.completionRate || 0) * (plan.metric?.views || 0);
    platformMap.set(plan.platform, current);
  }
  const byPlatform = [...platformMap.entries()]
    .map(([platform, value]) => ({
      platform: platform as Platform,
      count: value.count,
      views: value.views,
      likes: value.likes,
      engagementRate: value.views ? value.likes / value.views : 0,
      completionRate: value.views ? value.completion / value.views : 0,
    }))
    .sort((a, b) => b.views - a.views);

  const accountMap = new Map<string, { platform: string; views: number; likes: number; count: number }>();
  for (const plan of inRange) {
    const key = plan.accountName || plan.platform;
    const current = accountMap.get(key) || { platform: plan.platform, views: 0, likes: 0, count: 0 };
    current.views += plan.metric?.views || 0;
    current.likes += plan.metric?.likes || 0;
    current.count += 1;
    accountMap.set(key, current);
  }
  const byAccount = [...accountMap.entries()]
    .map(([accountName, value]) => ({ accountName, ...value }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 6);

  const top = [...inRange]
    .sort((a, b) => (b.metric?.views || 0) - (a.metric?.views || 0))
    .slice(0, 5)
    .map((plan) => ({
      planId: plan.id,
      projectId: plan.projectId,
      title: plan.title || plan.projectTitle,
      cover: plan.projectCover,
      platform: plan.platform,
      views: plan.metric?.views || 0,
      likes: plan.metric?.likes || 0,
      completionRate: plan.metric?.completionRate || 0,
    }));

  const upcoming = allPlans
    .filter((plan) => plan.status === 'scheduled')
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
    .slice(0, 6);

  const insights: string[] = [];
  if (!inRange.length) {
    insights.push('最近还没有发布数据。把已完成的成片排进发布台，回填一次数据就能看到复盘。');
  } else {
    if (byPlatform.length > 1) {
      const best = byPlatform[0];
      insights.push(`${best.platform} 是当前表现最好的平台，累计 ${best.views.toLocaleString('zh-CN')} 播放，平均互动率 ${(best.engagementRate * 100).toFixed(1)}%。`);
    }
    const bestPlan = top[0];
    if (bestPlan) {
      insights.push(`《${bestPlan.title.slice(0, 18)}》表现最好（${bestPlan.views.toLocaleString('zh-CN')} 播放），可以围绕同一选题做系列化拆解。`);
    }
    const averageCompletion = avgCompletion * 100;
    insights.push(
      averageCompletion >= 45
        ? `平均完播率 ${averageCompletion.toFixed(0)}%，钩子与节奏是健康的；下一步优先提升互动率（当前 ${(engagementRate * 100).toFixed(1)}%）。`
        : `平均完播率 ${averageCompletion.toFixed(0)}%，前 3 秒还有优化空间：把结论提前，或在前两句加入具体数字。`,
    );
    if (followers > 0) {
      insights.push(`本期新增粉丝 ${followers}，平均每万播放涨粉约 ${((followers / Math.max(1, views)) * 10000).toFixed(0)} 人。`);
    }
    const weekdayMap = new Map<string, number>();
    for (const plan of inRange) {
      const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(plan.publishedAt || plan.scheduledAt).getDay()];
      weekdayMap.set(weekday, (weekdayMap.get(weekday) || 0) + (plan.metric?.views || 0));
    }
    const bestWeekday = [...weekdayMap.entries()].sort((a, b) => b[1] - a[1])[0];
    if (bestWeekday && bestWeekday[1] > 0) {
      insights.push(`${bestWeekday[0]}发布的内容累计播放最高，可以把重点作品固定在这一天。`);
    }
  }

  return {
    days,
    summary: {
      published: published.length,
      views,
      likes,
      comments,
      shares,
      saves,
      followers,
      engagementRate,
      avgCompletion,
      avgWatchSeconds,
    },
    series,
    byPlatform,
    byAccount,
    top,
    upcoming,
    insights,
  };
}
