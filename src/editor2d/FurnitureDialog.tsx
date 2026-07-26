import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ORIGINAL_CATALOG, type CatalogItem } from '../domain/catalog';
import { MAX_CUSTOM_FURNITURE_NAME_LENGTH, validateCustomFurnitureInput } from '../domain/furniture';
import type { CustomFurnitureDefinition, DisplayUnit, FurnitureCategory } from '../domain/model';
import { useFocusTrap } from '../ui/useFocusTrap';

interface FurnitureDialogProps {
  displayUnit: DisplayUnit;
  onChoose: (item: CatalogItem) => void;
  onCustom: (definition: Omit<CustomFurnitureDefinition, 'id'>) => void;
  onClose: () => void;
}

export function FurnitureDialog({ displayUnit, onChoose, onCustom, onClose }: FurnitureDialogProps) {
  const dialogRef = useFocusTrap<HTMLDivElement>(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [custom, setCustom] = useState({ name: '', category: 'custom' as FurnitureCategory, width: '', depth: '', height: '', color: '#668c78' });
  const [error, setError] = useState<string | null>(null);
  const categories = useMemo(() => [...new Set(ORIGINAL_CATALOG.map((item) => item.category))], []);
  const matches = ORIGINAL_CATALOG.filter((item) => (category === 'all' || item.category === category) && `${item.name} ${item.category}`.toLowerCase().includes(search.trim().toLowerCase()));
  const submitCustom = (event: FormEvent) => {
    event.preventDefault();
    try { onCustom(validateCustomFurnitureInput(custom, displayUnit)); }
    catch (validationError) { setError(validationError instanceof Error ? validationError.message : 'Custom furniture is invalid.'); }
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return <div className="dialog-backdrop"><div ref={dialogRef} className="editor-dialog furniture-dialog" role="dialog" aria-modal="true" aria-labelledby="furniture-title" onKeyDown={keyDown}>
    <div className="panel-heading"><div><span className="eyebrow">Original primitives</span><h2 id="furniture-title">Choose furniture</h2></div><button className="icon-button" onClick={onClose} aria-label="Close furniture catalog">×</button></div>
    <div className="catalog-filters"><label>Search<input autoFocus type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search furniture" /></label><label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All categories</option>{categories.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label></div>
    <div className="catalog-grid">{matches.map((item) => <button key={item.id} onClick={() => onChoose(item)}><strong>{item.name}</strong><span>{item.category}</span><small>{item.width} × {item.depth} × {item.height} m</small></button>)}{!matches.length && <p>No catalog furniture matches.</p>}</div>
    <form className="custom-furniture-form" onSubmit={submitCustom}><h3>Custom furniture</h3><p>Plain numbers use your project unit ({displayUnit === 'metric' ? 'metres' : 'feet'}). Explicit units such as cm or in are also accepted.</p>
      <label>Name<input required maxLength={MAX_CUSTOM_FURNITURE_NAME_LENGTH} value={custom.name} onChange={(event) => setCustom({ ...custom, name: event.target.value })} /></label>
      <label>Category<select value={custom.category} onChange={(event) => setCustom({ ...custom, category: event.target.value as FurnitureCategory })}><option value="custom">Custom</option>{categories.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label>
      <div className="custom-dimensions">{(['width', 'depth', 'height'] as const).map((key) => <label key={key}>{key[0].toUpperCase() + key.slice(1)}<input required inputMode="decimal" value={custom[key]} onChange={(event) => setCustom({ ...custom, [key]: event.target.value })} /></label>)}</div>
      <label>Color<input type="color" value={custom.color} onChange={(event) => setCustom({ ...custom, color: event.target.value })} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}<button className="button button--primary">Create and place</button>
    </form>
  </div></div>;
}
