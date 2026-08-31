import { afterSize } from '../../component-util/resize-observer'
import { BaseComponent, setRef } from '../../vdom-util'
import { joinClassNames } from '../../util/html'
import { RefMap } from '../../util/RefMap'
import type { Ref } from 'react'
import { RowConfig } from '../header-tier'
import { renderColSpacer } from './util'
import { DayGridHeaderCell } from './DayGridHeaderCell'
import classNames from '../../styles.module.css'

export interface DayGridHeaderRowProps<BaseRenderProps, RenderProps> extends RowConfig<BaseRenderProps, RenderProps> {
  cellIsNarrow: boolean
  cellIsMicro: boolean
  className?: string
  height?: number
  colWidth?: number
  viewportWidth?: number
  innerHeightRef?: Ref<number>
  role?: string
  rowIndex?: number // 0-based ... optional?... for aria only?
  rowLevel: number // 0 is closest to body, higher-up is ++
  borderBottom?: boolean

  // virtualization (optional)
  // `dataConfigs` stays FULL; only the render is windowed. indices are into dataConfigs,
  // NOT into columns — cells carry colSpans, so the two differ. derive them with
  // computeSpannedCellRange()
  cellStartIndex?: number
  cellEndIndex?: number // exclusive
}

export class DayGridHeaderRow<BaseRenderProps extends { isDisabled: boolean }, RenderProps extends { text: string, isDisabled: boolean }> extends BaseComponent<DayGridHeaderRowProps<BaseRenderProps, RenderProps>> {
  // ref
  private innerHeightRefMap = new RefMap<string, number>(() => {
    afterSize(this.handleInnerHeights)
  })

  // internal
  private _isUnmounting: boolean
  private currentInnerHeight?: number

  render() {
    const { props, context } = this
    const { options } = context
    const { dataConfigs, colWidth } = props
    const isVirtual = props.cellStartIndex != null
    const cellStartIndex = props.cellStartIndex ?? 0
    const cellEndIndex = props.cellEndIndex ?? dataConfigs.length
    const visibleConfigs = isVirtual
      ? dataConfigs.slice(cellStartIndex, cellEndIndex)
      : dataConfigs

    // running ABSOLUTE column index — cells span, so it advances by colSpan, not by 1.
    // seeded by summing the spans skipped before the window, which also gives the
    // leading spacer's width
    let col = 0
    for (let i = 0; i < cellStartIndex; i++) {
      col += dataConfigs[i].colSpan || 1
    }

    let trailingColCount = 0
    for (let i = cellEndIndex; i < dataConfigs.length; i++) {
      trailingColCount += dataConfigs[i].colSpan || 1
    }

    // `?? 0` is load-bearing on the pre-measurement frame: virtualization is active but
    // colWidth isn't known yet, and the window is empty. Zero-width spacers render as
    // nothing; multiplying by undefined would put NaN into a style.
    const spacerColWidth = colWidth ?? 0
    const spacerStartWidth = col * spacerColWidth

    return (
      <div
        role={props.role as any /* !!! */}
        aria-rowindex={props.rowIndex != null ? 1 + props.rowIndex : undefined}
        className={joinClassNames(
          options.dayHeaderRowClass,
          props.className,
          classNames.flexRow,
          classNames.contentBox,
          props.borderBottom ? classNames.borderOnlyB : classNames.borderNone,
        )}
        style={{
          height: props.height,
        }}
      >
        {isVirtual && renderColSpacer(spacerStartWidth, 'spacer-start')}
        {visibleConfigs.map((dataConfig, i) => {
          const cellI = cellStartIndex + i
          const colIndex = col
          col += dataConfig.colSpan || 1

          return (
            <DayGridHeaderCell
              key={dataConfig.key}
              renderConfig={props.renderConfig}
              dataConfig={dataConfig}
              borderStart={Boolean(cellI)}
              colWidth={props.colWidth}
              viewportWidth={props.viewportWidth}
              innerHeightRef={this.innerHeightRefMap.createRef(dataConfig.key)}
              cellIsNarrow={props.cellIsNarrow}
              cellIsMicro={props.cellIsMicro}
              rowLevel={props.rowLevel}
              colIndex={colIndex}
            />
          )
        })}
        {isVirtual && renderColSpacer(trailingColCount * spacerColWidth, 'spacer-end')}
      </div>
    )
  }

  componentDidMount(): void {
    this._isUnmounting = false
  }

  private handleInnerHeights = () => {
    if (this._isUnmounting) return
    const innerHeightMap = this.innerHeightRefMap.current
    let max = 0

    for (const innerHeight of innerHeightMap.values()) {
      max = Math.max(max, innerHeight)
    }

    if (this.currentInnerHeight !== max) {
      this.currentInnerHeight = max
      setRef(this.props.innerHeightRef, max)
    }
  }

  componentWillUnmount(): void {
    this._isUnmounting = true
    this.currentInnerHeight = undefined
    setRef(this.props.innerHeightRef, null)
  }
}
