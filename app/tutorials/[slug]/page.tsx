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
      title: "教程不存在",
      description: "未找到对应使用教程。",
      path: `/tutorials/${encodeURIComponent(slug)}`,
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: guide.zh.seoTitle,
    description: guide.zh.description,
    path: `/tutorials/${guide.slug}`,
    locale: "zh-CN",
    alternatePaths: {
      zhPath: `/tutorials/${guide.slug}`,
      enPath: `/en/tutorials/${guide.slug}`,
    },
  });
}

export default async function TutorialDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  const guide = getSeoTutorialBySlug(slug);
  if (!guide) notFound();
  return <SeoTutorialLandingPage guide={guide} locale="zh-CN" />;
}
