import { useMemo, useState } from 'react';
import { api, urlMiniatura, type Product } from '../api';
import { Confirm, money, useToast } from './ui';

const colorsOf = (p: Product) => [...new Set(p.variants.map((v) => v.color))].slice(0, 5);
const sizesOf = (p: Product) => [...new Set(p.variants.map((v) => v.size))].sort();

export function ProductsTab({ token, products, onChanged, onCreate, onEdit, dialogOpen }: { token: string; products: Product[]; onChanged: () => Promise<void>; onCreate: () => void; onEdit: (p: Product) => void; dialogOpen: boolean }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'published' | 'drafts'>('all');
  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);
  const [generatingThumbs, setGeneratingThumbs] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  /** Reconvierte las fotos ya subidas al formato mas pequeno (WebP) en segundo plano
   *  y les crea la miniatura. El backend lo hace foto a foto; aqui se sondea el estado. */
  const reprocessImages = async () => {
    setReprocessing(true);
    try {
      await api.reprocessImages(token);
      for (;;) {
        await new Promise((r) => setTimeout(r, 4000));
        const s = await api.reprocessStatus(token);
        if (s.enCurso) continue;
        await onChanged();
        const ahorroMb = Math.max(0, s.bytesAntes - s.bytesDespues) / 1048576;
        toast.success(`${s.convertidas} de ${s.procesadas} fotos reconvertidas · ~${ahorroMb.toFixed(1)} MB menos en cada descarga.`);
        if (s.omitidas) toast.error(`${s.omitidas} fotos se omitieron (ya pesaban menos o no se pudieron leer).`);
        break;
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo lanzar el reproceso de fotos.');
    } finally {
      setReprocessing(false);
    }
  };

  /** Backfill de miniaturas para las fotos subidas antes de que existieran. */
  const generateThumbs = async () => {
    setGeneratingThumbs(true);
    try {
      const r = await api.generateThumbs(token);
      await onChanged();
      toast.success(r.generadas ? `${r.generadas} miniaturas generadas (${r.existentes} ya existían).` : 'No faltaba ninguna miniatura por generar.');
      if (r.omitidas) toast.error(`${r.omitidas} fotos se omitieron (ilegibles o ya pesaban menos que su miniatura).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron generar las miniaturas.');
    } finally {
      setGeneratingThumbs(false);
    }
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filter === 'published' && !p.published) return false;
      if (filter === 'drafts' && p.published) return false;
      if (!term) return true;
      return `${p.name} ${p.description} ${p.variants.map((v) => `${v.size} ${v.color} ${v.sku ?? ''}`).join(' ')}`.toLowerCase().includes(term);
    });
  }, [products, search, filter]);

  const togglePublished = async (p: Product) => {
    try {
      await api.updateProduct(token, p.id, { name: p.name, description: p.description, basePrice: p.basePrice, published: !p.published, isPremium: Boolean(p.isPremium), premiumRank: p.premiumRank ?? null, premium: p.premium ?? null });
      await onChanged();
      toast.success(p.published ? `"${p.name}" se ocultó de la tienda.` : `"${p.name}" ya está visible en la tienda.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cambiar la visibilidad.');
    }
  };

  const destroy = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await api.deleteProduct(token, pendingDelete.id);
      await onChanged();
      toast.success(`"${pendingDelete.name}" se eliminó.`);
      setPendingDelete(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo eliminar el producto.');
    } finally {
      setBusy(false);
    }
  };

  const counts = {
    all: products.length,
    published: products.filter((p) => p.published).length,
    drafts: products.filter((p) => !p.published).length,
  };

  return (
    <>
      <header className="adm-head">
        <div>
          <h1>Catálogo</h1>
          <p>Da de alta tus prendas, sus tallas y sus fotos. Solo lo publicado se vende.</p>
        </div>
        <div className="adm-tools">
          <button type="button" className="adm-btn" onClick={generateThumbs} disabled={generatingThumbs || reprocessing || dialogOpen} title="Genera las miniaturas de 600 px para las fotos que aun no la tienen">
            {generatingThumbs ? 'Generando…' : 'Miniaturas'}
          </button>
          <button type="button" className="adm-btn" onClick={reprocessImages} disabled={reprocessing || generatingThumbs || dialogOpen} title="Reconvierte las fotos ya subidas al formato mas pequeno (WebP) y les crea la miniatura; tarda varios minutos">
            {reprocessing ? 'Optimizando…' : 'WebP'}
          </button>
          <button type="button" className="adm-btn adm-btn-primary" onClick={onCreate} disabled={dialogOpen}>
            + Nuevo producto
          </button>
        </div>
      </header>

      <div className="adm-filters">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre, talla, color o SKU"
          aria-label="Buscar productos"
          style={{ flex: '1 1 260px', minWidth: 200, padding: '9px 13px', border: '1px solid var(--j-line)', background: '#fff', font: 'inherit', fontSize: 14 }}
        />
        {(
          [
            ['all', 'Todos'],
            ['published', 'Publicados'],
            ['drafts', 'Borradores'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className="adm-pill" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {label} ({counts[key]})
          </button>
        ))}
      </div>

      <div className="adm-cards">
        {visible.length === 0 && (
          <div className="adm-empty">
            <h3>{products.length === 0 ? 'Aun no hay productos' : 'Nada coincide con la busqueda'}</h3>
            <p>
              {products.length === 0
                ? 'Crea tu primera prenda y publicala para que aparezca en la tienda.'
                : 'Prueba con otro nombre o cambia el filtro.'}
            </p>
          </div>
        )}

        {visible.map((p) => {
          const sizes = sizesOf(p);
          return (
            <article className="adm-card" key={p.id}>
              <div className="adm-thumb">
                {p.images[0] ? <img src={urlMiniatura(p.images[0])} alt={p.images[0].altText || p.name} /> : <span className="adm-thumb-empty">J</span>}
                <span className="adm-thumb-flag" data-on={p.published}>
                  {p.published ? 'Publicado' : 'Borrador'}
                </span>
              </div>

              <div className="adm-card-body">
                <h3>{p.name}{p.isPremium && <span className="adm-premium-tag">Premium</span>}</h3>
                {p.description && <p>{p.description}</p>}

                {colorsOf(p).length > 0 && (
                  <div className="adm-swatches">
                    {colorsOf(p).map((c) => (
                      <span className="adm-swatch" key={c}>
                        {c}
                      </span>
                    ))}
                  </div>
                )}
                {sizes.length > 0 && <p className="adm-hint" style={{ marginTop: 6 }}>Tallas: {sizes.join(' · ')}</p>}
                {p.variants.length === 0 && <p className="adm-hint" style={{ marginTop: 6 }}>Todavia no hay variantes.</p>}

                <div className="adm-card-meta">
                  <span className="adm-price">
                    {money(p.basePrice)}
                    {p.variants.some((v) => v.priceOverride != null) && <small> base</small>}
                  </span>
                  <span className="adm-hint">{p.variants.length} tallas</span>
                </div>

                <div className="adm-card-actions">
                  <button type="button" className="adm-btn adm-btn-sm" onClick={() => onEdit(p)}>
                    Editar
                  </button>
                  <button type="button" className="adm-btn adm-btn-sm" onClick={() => togglePublished(p)}>
                    {p.published ? 'Ocultar' : 'Publicar'}
                  </button>
                  <button type="button" className="adm-btn adm-btn-sm adm-btn-danger" onClick={() => setPendingDelete(p)}>
                    Borrar
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <Confirm
        open={pendingDelete !== null}
        title={`Eliminar "${pendingDelete?.name ?? ''}"`}
        body="Se borrara el producto con todas sus tallas y sus fotos. Los pedidos ya realizados no se ven afectados. Esta accion no se puede deshacer."
        summary={
          pendingDelete && (
            <>
              <strong>{pendingDelete.name}</strong>
              <br />
              {pendingDelete.variants.length} variantes · {pendingDelete.images.length} fotos
            </>
          )
        }
        confirmLabel="Si, eliminar"
        danger
        busy={busy}
        onConfirm={destroy}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}