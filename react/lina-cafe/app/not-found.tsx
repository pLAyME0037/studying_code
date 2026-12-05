// webc_pos serve_error(): unknown paths render the bare shell with the
// status title and the same heading markup (src/http/serve.c).
export const metadata = { title: { absolute: "404 Not Found" } };

export default function NotFound() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold">404 Not Found</h1>
    </div>
  );
}
