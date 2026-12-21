import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return null;
};

export default function App() {
  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>Galería de variantes</h1>
        <p className={styles.text}>
          Minigalería de fotos y vídeos por variante. Ábrela desde el admin de Shopify de tu tienda.
        </p>
      </div>
    </div>
  );
}
