import { redirect } from 'next/navigation';

export default function CampaignRedirectPage({ params }: { params: { id: string } }) {
  redirect(`/lookups/${params.id}`);
}
