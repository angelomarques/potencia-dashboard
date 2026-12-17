-- Website Articles CMS schema and links to AI Content Studio items

CREATE TABLE IF NOT EXISTS cms_articles (
  id TEXT PRIMARY KEY NOT NULL,
  project_slug TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  excerpt TEXT,
  body_markdown TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  locale TEXT NOT NULL DEFAULT 'pt-BR',
  category TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  cover_image_url TEXT,
  cover_image_alt TEXT,
  author_name TEXT,
  seo_title TEXT,
  seo_description TEXT,
  canonical_url TEXT,
  reading_time_minutes INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  scheduled_for INTEGER,
  published_at INTEGER,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE(project_slug, slug)
);

CREATE TABLE IF NOT EXISTS cms_article_content_links (
  article_id TEXT NOT NULL REFERENCES cms_articles(id) ON DELETE CASCADE,
  content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL DEFAULT 'promotion',
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (article_id, content_item_id)
);

CREATE INDEX IF NOT EXISTS idx_cms_articles_project_status ON cms_articles(project_slug, status);
CREATE INDEX IF NOT EXISTS idx_cms_articles_published_at ON cms_articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_cms_articles_updated_at ON cms_articles(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cms_article_content_links_content ON cms_article_content_links(content_item_id);
