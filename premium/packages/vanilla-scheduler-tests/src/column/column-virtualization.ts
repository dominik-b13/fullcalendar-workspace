import { getBoundingRect } from '@fullcalendar-tests/standard/lib/dom-geom'
import { waitTimeout, ignoreResizeObserverLoops } from '@fullcalendar-tests/standard/lib/misc'
import { findElements } from '@fullcalendar-tests/standard/lib/dom-misc'
import internalClassNames from 'fullcalendar/protected-styles'
import { ResourceTimeGridViewWrapper } from '../lib/wrappers/ResourceTimeGridViewWrapper'

/*
Column virtualization only engages when the view can scroll horizontally, which means
dayMinWidth must force the canvas wider than the viewport. RESOURCE_CNT * DAY_MIN_WIDTH is
deliberately far wider than karma's 1280px window.
*/
const RESOURCE_CNT = 60
const DAY_MIN_WIDTH = 200

describe('vresource column virtualization', () => {
  pushOptions({
    now: '2015-11-16',
    initialView: 'resourceTimeGridDay',
    dayMinWidth: DAY_MIN_WIDTH,
    scrollTime: '00:00',
    resources: buildResources(RESOURCE_CNT),
  })

  /*
  Scrolls every horizontally-overflowing pane (header, all-day, body) to the same offset.

  Why not just set scrollLeft on the body and let ScrollerSyncer propagate: the syncer only
  re-elects a master scroller on DEVICE scrolls (ScrollListener.getIsDevice() is
  wheel||mouse||touch), and a bare scrollLeft assignment reports isDevice:false. So a
  programmatic scroll on a non-master pane syncs nothing. That is pre-existing syncer
  behavior; driving the panes together is what a real user scroll ends up doing, and it
  isolates what these tests are actually about -- the spacer math.
  */
  async function scrollXTo(viewWrapper: ResourceTimeGridViewWrapper, x: number) {
    const els = findElements(viewWrapper.el, '.' + internalClassNames.internalScroller)
    let scrolled = 0

    for (const el of els) {
      if (el.scrollWidth > el.clientWidth + 1) {
        el.scrollLeft = x
        scrolled += 1
      }
    }

    expect(scrolled).toBeGreaterThan(0)
    await waitTimeout(100) // beyond the 10ms virtualizer scroll debounce
  }

  function getMountedResourceIds(viewWrapper: ResourceTimeGridViewWrapper): string[] {
    return viewWrapper.timeGrid.getResourceIds()
  }

  /*
  Ids are zero-padded on purpose: DEFAULT_RESOURCE_ORDER sorts by 'id,title' as STRINGS,
  so unpadded 'r10' would sort before 'r2' and column order would stop matching numeric
  order — which is what these tests use to reason about the window.
  */
  function buildResources(cnt: number) {
    const resources = []
    for (let i = 0; i < cnt; i += 1) {
      const num = String(i).padStart(2, '0')
      resources.push({ id: 'r' + num, title: 'Resource ' + num })
    }
    return resources
  }

  function resourceIndex(resourceId: string): number {
    return Number(resourceId.substring(1))
  }

  describe('when enabled', () => {
    pushOptions({
      virtualization: true,
    })

    it('mounts only a contiguous window of columns', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        const mounted = getMountedResourceIds(viewWrapper)

        // far fewer than the total, but never zero
        expect(mounted.length).toBeGreaterThan(0)
        expect(mounted.length).toBeLessThan(RESOURCE_CNT / 2)

        // and contiguous, in order, anchored at the start since we haven't scrolled
        const indices = mounted.map(resourceIndex)
        expect(indices[0]).toBe(0)
        for (let i = 1; i < indices.length; i += 1) {
          expect(indices[i]).toBe(indices[i - 1] + 1)
        }
      })
    })

    it('mounts a later window after scrolling horizontally', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        const before = getMountedResourceIds(viewWrapper).map(resourceIndex)

        // jump ~20 columns in
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        const after = getMountedResourceIds(viewWrapper).map(resourceIndex)

        expect(after.length).toBeGreaterThan(0)
        expect(after[0]).toBeGreaterThan(before[before.length - 1])
        // the window brackets the scrolled-to column
        expect(after[0]).toBeLessThanOrEqual(20)
        expect(after[after.length - 1]).toBeGreaterThanOrEqual(20)
      })
    })

    it('leaves the header whole so it can anchor the windowed body', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        expect(getMountedResourceIds(viewWrapper).length).toBeLessThan(RESOURCE_CNT / 2)
        // only the timed lanes are windowed
        expect(viewWrapper.header.getResourceIds().length).toBe(RESOURCE_CNT)
      })
    })

    it('keeps header cells aligned with their body columns after scrolling', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        const mounted = getMountedResourceIds(viewWrapper)
        const headerWrapper = viewWrapper.header

        // check a column in the middle of the window, away from any edge effects
        const resourceId = mounted[Math.floor(mounted.length / 2)]
        const bodyEls = viewWrapper.timeGrid.getDayEls(resourceId, '2015-11-16')
        const headerEls = headerWrapper.getResourceEls(resourceId)

        expect(bodyEls.length).toBe(1)
        expect(headerEls.length).toBe(1)

        const bodyRect = getBoundingRect(bodyEls[0])
        const headerRect = getBoundingRect(headerEls[0])

        // this is what a mis-sized spacer on either side would break
        expect(Math.abs(bodyRect.left - headerRect.left)).toBeLessThan(2)
        expect(Math.abs(bodyRect.right - headerRect.right)).toBeLessThan(2)
      })
    })

    // Guards the getCellEl rebase: with a windowed render, DOM order no longer implies
    // column position, so aria-colindex must carry the ABSOLUTE index.
    it('reports absolute aria-colindex on mounted columns', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        // .fc-timegrid-day scopes this to the TIMED lanes. A bare [role=gridcell] would
        // also match the all-day row, which is deliberately not virtualized.
        const cellEls = findElements(
          viewWrapper.el,
          '.fc-timegrid-body .fc-timegrid-day[data-resource-id]',
        )
        expect(cellEls.length).toBeGreaterThan(0)

        for (const cellEl of cellEls) {
          const resourceId = cellEl.getAttribute('data-resource-id')
          const colIndex = Number(cellEl.getAttribute('aria-colindex'))
          // aria-colindex is 1-based
          expect(colIndex).toBe(resourceIndex(resourceId) + 1)
        }
      })
    })

    it('still resolves dateClick to the resource under the cursor when scrolled', async () => {
      await ignoreResizeObserverLoops(async () => {
        let clickInfo = null
        const calendar = initCalendar({
          dateClick(info) {
            clickInfo = info
          },
        })
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        const mounted = getMountedResourceIds(viewWrapper)
        const resourceId = mounted[Math.floor(mounted.length / 2)]

        await new Promise<void>((resolve) => {
          $.simulateByPoint('drag', {
            point: viewWrapper.timeGrid.getPoint(resourceId, '2015-11-16T02:00:00Z'),
            callback() {
              resolve()
            },
          })
        })
        await waitTimeout()

        expect(clickInfo).toBeTruthy()
        expect(clickInfo.resource.id).toBe(resourceId)
        // the element handed to the callback must be the one actually clicked --
        // this is what breaks if getCellEl isn't rebased onto the first mounted column
        expect(clickInfo.dayEl.getAttribute('data-resource-id')).toBe(resourceId)
      })
    })

    // Drag/drop and selection resolve targets through TimeGridCols.queryHit, which does
    // arithmetic against the FULL canvas width and indexes the FULL `cells` array. Both
    // survive windowing by construction, but these pin it down at a scroll offset far from
    // column 0, where an off-by-startIndex would show up.
    it('drops an event onto the correct resource when scrolled', async () => {
      await ignoreResizeObserverLoops(async () => {
        let dropInfo = null
        const calendar = initCalendar({
          editable: true,
          events: [
            {
              title: 'ev',
              className: 'ev',
              start: '2015-11-16T02:00:00',
              end: '2015-11-16T03:00:00',
              resourceId: 'r20',
            },
          ],
          eventDrop(info) {
            dropInfo = info
          },
        })
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        // r20 is mounted (we scrolled to it); drop it two columns over
        const mounted = getMountedResourceIds(viewWrapper)
        expect(mounted).toContain('r20')
        expect(mounted).toContain('r22')

        await new Promise<void>((resolve) => {
          $('.ev').simulate('drag', {
            localPoint: { top: 1, left: '50%' },
            end: viewWrapper.timeGrid.getPoint('r22', '2015-11-16T05:00:00Z'),
            callback() {
              resolve()
            },
          })
        })
        await waitTimeout()

        expect(dropInfo).toBeTruthy()
        const resources = dropInfo.event.getResources()
        expect(resources.length).toBe(1)
        expect(resources[0].id).toBe('r22')
      })
    })

    it('selects a range on the correct resource when scrolled', async () => {
      await ignoreResizeObserverLoops(async () => {
        let selectInfo = null
        const calendar = initCalendar({
          selectable: true,
          select(info) {
            selectInfo = info
          },
        })
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        await scrollXTo(viewWrapper, DAY_MIN_WIDTH * 20)

        const mounted = getMountedResourceIds(viewWrapper)
        const resourceId = mounted[Math.floor(mounted.length / 2)]

        await new Promise<void>((resolve) => {
          $.simulateByPoint('drag', {
            point: viewWrapper.timeGrid.getPoint(resourceId, '2015-11-16T02:00:00Z'),
            end: viewWrapper.timeGrid.getPoint(resourceId, '2015-11-16T04:00:00Z'),
            callback() {
              resolve()
            },
          })
        })
        await waitTimeout()

        expect(selectInfo).toBeTruthy()
        expect(selectInfo.resource.id).toBe(resourceId)
      })
    })

    describe('with datesAboveResources over multiple days', () => {
      pushOptions({
        initialView: 'resourceTimeGridWeek',
        datesAboveResources: true,
      })

      it('mounts a window and keeps spanning date headers aligned', async () => {
        await ignoreResizeObserverLoops(async () => {
          const calendar = initCalendar()
          await waitTimeout()

          const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
          const mounted = getMountedResourceIds(viewWrapper)

          // 7 days * RESOURCE_CNT columns in total -- only a sliver should mount
          expect(mounted.length).toBeGreaterThan(0)
          expect(mounted.length).toBeLessThan(RESOURCE_CNT)

          // the header stays whole, spanning date cells included
          const dateCellEls = findElements(
            viewWrapper.el,
            '.fc-timegrid-header [role=columnheader][data-date]:not([data-resource-id])',
          )
          expect(dateCellEls.length).toBeGreaterThan(0)
          const spans = dateCellEls.map((el) => Number(el.getAttribute('aria-colspan') || 1))
          expect(Math.max(...spans)).toBeGreaterThan(1)
        })
      })
    })
  })

  describe('when disabled', () => {
    pushOptions({
      virtualization: false,
    })

    it('mounts every column', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        expect(getMountedResourceIds(viewWrapper).length).toBe(RESOURCE_CNT)
      })
    })

    it('emits no spacer elements', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        const spacerEls = findElements(viewWrapper.el, '.fc-timegrid-body [role=presentation]')
        expect(spacerEls.length).toBe(0)
      })
    })
  })

  // Without dayMinWidth the columns are liquid and there is nothing to scroll, so
  // virtualization must stay out of the way even when the option is on.
  describe('when columns fit the viewport', () => {
    pushOptions({
      virtualization: true,
      dayMinWidth: undefined,
      resources: buildResources(3),
    })

    it('mounts every column', async () => {
      await ignoreResizeObserverLoops(async () => {
        const calendar = initCalendar()
        await waitTimeout()

        const viewWrapper = new ResourceTimeGridViewWrapper(calendar)
        expect(getMountedResourceIds(viewWrapper).length).toBe(3)
      })
    })
  })
})
