// schema.org structured data for search engines. `data` is one object or a list of them.
// "<" is escaped so text inside the JSON can never close the script tag.
export function JsonLd({ data }) {
  const list = Array.isArray(data) ? data : [data];
  return list.map((item, i) => (
    <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(item).replace(/</g, '\\u003c') }} />
  ));
}
