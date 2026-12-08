import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, inject, signal, untracked, viewChild } from '@angular/core';
import * as L from 'leaflet';
import { Subscription } from 'rxjs';
import { ApiService } from '../core/api.service';
import { MapCluster, Media } from '../core/models';
import { PagedList } from '../core/paged-list';
import { ViewerService } from '../core/viewer.service';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { MediaGrid } from '../shared/media-grid';

/** Normalizes Leaflet bounds into the API's "west,south,east,north" (handles wrapped longitudes). */
export function boundsToBbox(west: number, south: number, east: number, north: number): string {
  if (east - west >= 360) return `-180,${Math.max(south, -90)},180,${Math.min(north, 90)}`;
  const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
  return `${wrap(west)},${Math.max(south, -90)},${wrap(east)},${Math.min(north, 90)}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

@Component({
  selector: 'app-map',
  imports: [MediaGrid, InfiniteScroll],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="layout" [class.with-panel]="selected()">
      <div #mapEl class="map"></div>
      @if (selected(); as c) {
        <aside class="panel">
          <header>
            <div>
              <strong>{{ c.placeName ?? 'Selected area' }}</strong>
              <p class="muted small">{{ c.count }} items</p>
            </div>
            <div class="actions">
              <button type="button" class="btn" (click)="zoomTo(c)">Zoom here</button>
              <button type="button" class="btn" (click)="selected.set(null)" aria-label="Close">✕</button>
            </div>
          </header>
          <app-media-grid [items]="list.items()" (open)="open($event)" />
          @if (list.loading()) {
            <p class="loading">Loading…</p>
          }
          <div class="sentinel" appInfiniteScroll rootMargin="400px" (reached)="list.loadMore()"></div>
        </aside>
      }
    </div>
    @if (empty()) {
      <p class="hint muted small">No geotagged photos in this area.</p>
    }
  `,
  styleUrl: './map.scss',
})
export class MapPage implements AfterViewInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly viewer = inject(ViewerService);
  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');
  private map?: L.Map;
  private layer = L.layerGroup();
  private sub?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;

  readonly selected = signal<MapCluster | null>(null);
  readonly empty = signal(false);

  readonly list = new PagedList<Media>((cursor) => {
    const c = this.selected();
    const pad = 1e-6;
    const bbox = c ? `${c.bbox[0] - pad},${c.bbox[1] - pad},${c.bbox[2] + pad},${c.bbox[3] + pad}` : undefined;
    return this.api.media({ bbox }, cursor, 60);
  });

  constructor() {
    effect(() => {
      const c = this.selected();
      untracked(() => {
        this.list.reset();
        if (c) this.list.loadMore();
        setTimeout(() => this.map?.invalidateSize(), 50);
      });
    });
    effect(() => this.viewer.updateItems(this.list.items()));
  }

  ngAfterViewInit(): void {
    const saved = JSON.parse(sessionStorage.getItem('mapView') ?? 'null') as { lat: number; lng: number; zoom: number } | null;
    this.map = L.map(this.mapEl().nativeElement, { worldCopyJump: true, minZoom: 2 }).setView(
      saved ? [saved.lat, saved.lng] : [20, -40],
      saved?.zoom ?? 3,
    );
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(this.map);
    this.layer.addTo(this.map);
    this.map.on('moveend', () => this.scheduleLoad());
    this.load(!saved);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.timer);
    this.map?.remove();
  }

  private scheduleLoad(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(false), 250);
  }

  private load(fitToData: boolean): void {
    const map = this.map;
    if (!map) return;
    const center = map.getCenter();
    sessionStorage.setItem('mapView', JSON.stringify({ lat: center.lat, lng: center.lng, zoom: map.getZoom() }));
    const b = map.getBounds();
    const bbox = fitToData ? '-180,-90,180,90' : boundsToBbox(b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
    this.sub?.unsubscribe();
    this.sub = this.api.mapClusters(bbox, fitToData ? 3 : map.getZoom()).subscribe((res) => {
      this.empty.set(!res.clusters.length);
      if (fitToData && res.clusters.length) {
        const bounds = L.latLngBounds(res.clusters.map((c) => [c.lat, c.lng] as [number, number]));
        map.fitBounds(bounds.pad(0.2), { maxZoom: 12 });
        return; // moveend triggers a load for the new view
      }
      this.render(res.clusters);
    });
  }

  private render(clusters: MapCluster[]): void {
    this.layer.clearLayers();
    for (const c of clusters) {
      const size = c.count > 99 ? 64 : c.count > 9 ? 56 : 48;
      const icon = L.divIcon({
        className: 'ng-cluster',
        iconSize: [size, size],
        html: `<img src="${c.cover.thumbs.small}" alt="" loading="lazy"/>${c.count > 1 ? `<span>${c.count}</span>` : ''}`,
      });
      const marker = L.marker([c.lat, c.lng], { icon, title: c.placeName ? escapeHtml(c.placeName) : '' });
      marker.on('click', () => this.onClusterClick(c));
      this.layer.addLayer(marker);
    }
  }

  private onClusterClick(c: MapCluster): void {
    if (c.count === 1) {
      this.viewer.open([c.cover], 0);
      return;
    }
    this.selected.set(c);
  }

  zoomTo(c: MapCluster): void {
    const [w, s, e, n] = c.bbox;
    if (w === e && s === n) this.map?.setView([s, w], Math.min((this.map?.getZoom() ?? 3) + 3, 18));
    else this.map?.fitBounds([[s, w], [n, e]], { padding: [40, 40], maxZoom: 18 });
  }

  open(index: number): void {
    this.viewer.open(this.list.items(), index, () => this.list.loadMore());
  }
}
