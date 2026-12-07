import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SeoTutorialLandingPage } from "@/components/tutorials/SeoTutorialLandingPage";
import { buildPageMetadata } from "@/lib/seo";
import { getSeoTutorialBySlug, SEO_TUTORIAL_GUIDES } from "@/lib/seo-tutorials";

export function generateStaticParams() {
  return SEO_TUTORIAL_GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const guide = getSeoTutorialBySlug(slug);
  if (!guide) {
    return buildPageMetadata({
      title: "Guide Not Found",
      description: "The requested tutorial guide could not be found.",
      path: `/en/tutorials/${encodeURIComponent(slug)}`,
      locale: "en",
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: guide.en.seoTitle,
    description: guide.en.description,
    path: `/en/tutorials/${guide.slug}`,
    locale: "en",
    alternatePaths: {
      zhPath: `/tutorials/${guide.slug}`,
      enPath: `/en/tutorials/${guide.slug}`,
    },
  });
}

export default async function EnTutorialDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  const guide = getSeoTutorialBySlug(slug);
  if (!guide) notFound();
  return <SeoTutorialLandingPage guide={guide} locale="en" />;
}
