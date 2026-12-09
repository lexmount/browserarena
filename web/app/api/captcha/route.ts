import { loadCaptchaCampaigns, loadCaptchaCampaignById, compareCaptchaCampaigns } from "@/lib/captcha-data";
import { comparisonRelease } from '@/lib/comparison-release';
import { CAMPAIGN_ID } from "../../../../src/benchmarks/captcha/publication";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("campaign");
  if (id !== null && !CAMPAIGN_ID.test(id)) return Response.json({ error: "Invalid campaign ID" }, { status: 400 });
  const campaigns = await loadCaptchaCampaigns();
  if (id !== null) {
    const campaign = campaigns.find(item => item.id === id) || await loadCaptchaCampaignById(id);
    return campaign ? Response.json(campaign) : Response.json({ error: "Campaign not found" }, { status: 404 });
  }
  const release = comparisonRelease();
  const comparison = release?.captcha_campaigns ? compareCaptchaCampaigns(campaigns, release.captcha_campaigns) : null;
  return Response.json({ benchmark: "captcha", campaigns, ...(comparison && { comparison: {
    publication_date: release!.date, protocol_version: comparison.protocol_version,
    source_campaigns: release!.captcha_campaigns, types: comparison.columns, cells: comparison.cells.filter(cell => comparison.columns.some(type => type.id === cell.type)),
  } }) });
}
