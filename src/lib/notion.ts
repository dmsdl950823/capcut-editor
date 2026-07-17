const API = "https://api.notion.com/v1";
const notionHeaders = (token: string) => ({ Authorization: `Bearer ${token}`, "Notion-Version": "2025-09-03", "Content-Type": "application/json" });
const notionToken = () => process.env.NOTION_TOKEN || process.env.NOTION_API_KEY;

async function resolveDataSourceId(token: string) {
  const explicit = process.env.NOTION_DATA_SOURCE_ID;
  if (explicit) return explicit.replace(/^collection:\/\//, "");
  const databaseId = process.env.DATABASE_ID || process.env.NOTION_SHORTS_DATABASE_ID;
  if (!databaseId) return undefined;
  const response = await fetch(`${API}/databases/${databaseId}`, { headers: notionHeaders(token) });
  if (!response.ok) throw new Error(`Notion DB 확인 실패 (${response.status}): ${await response.text()}`);
  const database = await response.json() as { data_sources?: Array<{ id: string }> };
  return database.data_sources?.[0]?.id || databaseId;
}

const plain = (items: unknown) => Array.isArray(items) ? items.map((x: any) => x?.plain_text || x?.text?.content || "").join("") : "";
const propertyValue = (property: any): unknown => {
  if (!property) return null;
  if (property.type === "title" || property.type === "rich_text") return plain(property[property.type]);
  if (property.type === "select" || property.type === "status") return property[property.type]?.name || null;
  if (property.type === "multi_select") return (property.multi_select || []).map((x: any) => x.name);
  if (property.type === "number") return property.number;
  if (property.type === "url") return property.url;
  return null;
};
const simplifyPage = (page: any) => Object.fromEntries(Object.entries(page.properties || {}).map(([key, value]) => [key, propertyValue(value)]));

export async function fetchNotionOptions() {
  const token = notionToken(); if (!token) return { categories: [], subcategories: [] };
  const id = await resolveDataSourceId(token); if (!id) return { categories: [], subcategories: [] };
  const response = await fetch(`${API}/data_sources/${id}`, { headers: notionHeaders(token) });
  if (!response.ok) throw new Error(`Notion 스키마 조회 실패 (${response.status})`);
  const source = await response.json() as any;
  const categories = (source.properties?.[process.env.NOTION_CATEGORY_PROPERTY || "카테고리"]?.select?.options || []).map((x: any) => x.name);
  const subcategories = (source.properties?.[process.env.NOTION_SUBCATEGORY_PROPERTY || "Hook 카테고리"]?.multi_select?.options || []).map((x: any) => x.name);
  return { categories, subcategories };
}

async function queryReferencePages(category: string, subcategories: string[]) {
  const token = notionToken(); if (!token) return [];
  const id = await resolveDataSourceId(token); if (!id) return [];
  const status = process.env.NOTION_STATUS_PROPERTY || "Status", categoryProp = process.env.NOTION_CATEGORY_PROPERTY || "카테고리";
  const subcategoryProp = process.env.NOTION_SUBCATEGORY_PROPERTY || "Hook 카테고리", done = process.env.NOTION_DONE_VALUE || "DONE";
  const and: any[] = [{ property: status, status: { equals: done } }, { property: categoryProp, select: { equals: category } }];
  if (subcategories.length) and.push({ or: subcategories.map(value => ({ property: subcategoryProp, multi_select: { contains: value } })) });
  const response = await fetch(`${API}/data_sources/${id}/query`, { method:"POST", headers:notionHeaders(token), body:JSON.stringify({ filter:{ and }, page_size:100, sorts:[{property:"조회수",direction:"descending"}] }) });
  if (!response.ok) throw new Error(`Notion 조회 실패 (${response.status}): ${await response.text()}`);
  const json = await response.json() as { results?: any[] };
  return json.results || [];
}

export async function fetchReferenceCatalog(category: string, subcategories: string[]) {
  const pages = await queryReferencePages(category, subcategories);
  return pages.map(page => { const p = simplifyPage(page); return { id:page.id, url:page.url, title:p["제목"] || "제목 없음", views:p["조회수"] || 0, subcategories:p["Hook 카테고리"] || [], formulas:p["Hook Formula"] || [], emotion:p["Emotion"] || [] }; });
}

export async function searchReferenceCatalog(query: string) {
  const token = notionToken(); if (!token) return [];
  const id = await resolveDataSourceId(token); if (!id) return [];
  const status = process.env.NOTION_STATUS_PROPERTY || "Status", done = process.env.NOTION_DONE_VALUE || "DONE";
  const and: any[] = [{ property:status, status:{ equals:done } }];
  if (query.trim()) and.push({ property:"제목", title:{ contains:query.trim() } });
  const response = await fetch(`${API}/data_sources/${id}/query`, { method:"POST", headers:notionHeaders(token), body:JSON.stringify({ filter:{and}, page_size:50, sorts:[{property:"조회수",direction:"descending"}] }) });
  if (!response.ok) throw new Error(`Notion 레퍼런스 검색 실패 (${response.status})`);
  const json = await response.json() as { results?: any[] };
  return (json.results || []).map(page => { const p=simplifyPage(page); return { id:page.id,url:page.url,title:p["제목"]||"제목 없음",views:p["조회수"]||0,category:p["카테고리"]||"",subcategories:p["Hook 카테고리"]||[],formulas:p["Hook Formula"]||[] }; });
}

async function fetchPageText(token: string, pageId: string) {
  const chunks: string[] = []; let cursor: string | undefined;
  do {
    const suffix = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : "?page_size=100";
    const response = await fetch(`${API}/blocks/${pageId}/children${suffix}`, { headers:notionHeaders(token) });
    if (!response.ok) break;
    const json = await response.json() as any;
    for (const block of json.results || []) { const value = block[block.type]; const text = plain(value?.rich_text); if (text) chunks.push(text); }
    cursor = json.has_more ? json.next_cursor : undefined;
  } while (cursor && chunks.join("\n").length < 8000);
  return chunks.join("\n").slice(0,8000);
}

export async function fetchSuccessfulReferences(category: string, subcategories: string[] = [], selectedIds: string[] = [], spotlightId?: string) {
  const token = notionToken(); if (!token) return [];
  const pages = await queryReferencePages(category, subcategories);
  const chosen = selectedIds.length ? pages.filter(page => selectedIds.includes(page.id)) : pages.slice(0,20);
  if (spotlightId && !chosen.some(page => page.id === spotlightId)) {
    const response = await fetch(`${API}/pages/${spotlightId}`, { headers:notionHeaders(token) });
    if (response.ok) chosen.unshift(await response.json());
  }
  return Promise.all(chosen.slice(0,30).map(async page => ({ id:page.id, url:page.url, spotlight:page.id===spotlightId, properties:simplifyPage(page), pageContent:await fetchPageText(token,page.id) })));
}
