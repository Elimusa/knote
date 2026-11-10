import { For, Show, createSignal } from 'solid-js'
import { models, currentModelId, api, unwrap, toast, refreshModels, modelFormOpen, setModelFormOpen, editingModelId, setEditingModelId } from '../../store'
import ModelFormModal from '../ModelFormModal'
import { daucusConfirm } from '../../daucus'
import { Puzzle, Info, Check, Plug, Hourglass, Pencil, Trash } from '../../icon'
import { t, errText } from '../../i18n'

export default function ModelsPanel() {
  const [testingId, setTestingId] = createSignal<number | null>(null)

  async function setCurrent(id: number): Promise<void> {
    try {
      await unwrap(api().modelSetCurrent(id))
      await refreshModels()
      toast(t('models.setCurrentOk'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function test(id: number): Promise<void> {
    setTestingId(id)
    try {
      const r = await unwrap(api().modelTest(id))
      toast(t('models.testOk', { ms: r.ms }))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setTestingId(null)
    }
  }

  async function remove(id: number): Promise<void> {
    const m = models().find((x) => x.id === id)
    const ok = await daucusConfirm({
      title: t('models.removeTitle'),
      message: t('models.removeMsg', { name: m?.name ?? t('models.thatModel') }),
      okText: t('models.removeOk'),
      kind: 'danger'
    })
    if (!ok) return
    try {
      await unwrap(api().modelDelete(id))
      await refreshModels()
      toast(t('models.removed'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  function edit(id: number): void {
    setEditingModelId(id)
    setModelFormOpen(true)
  }

  return (
    <div class="page wide">
      <div class="panel-head" style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px' }}>
        <h2><Puzzle /> {t('models.title')}</h2>
        <button
          class="btn primary"
          onClick={() => {
            setEditingModelId(null)
            setModelFormOpen(true)
          }}
        >
          {t('models.add')}
        </button>
      </div>
      <div class="callout" style={{ 'margin-bottom': '16px' }}>
        <span class="i"><Info /></span>
        <span>{t('models.callout')}</span>
      </div>

      <Show
        when={models().length > 0}
        fallback={
          <div class="empty">
            <div class="ic"><Puzzle /></div>{t('models.empty')}
          </div>
        }
      >
        <table class="mtable">
          <thead>
            <tr>
              <th class="idx">{t('models.colIdx')}</th>
              <th style={{ width: '26%' }}>{t('models.colName')}</th>
              <th>{t('models.colUrl')}</th>
              <th style={{ width: '16%' }}>{t('models.colKey')}</th>
              <th style={{ width: '110px', 'text-align': 'right' }}>{t('models.colActions')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={models()}>
              {(m, i) => (
                <tr>
                  <td class="idx">{i() + 1}</td>
                  <td>
                    <div class="nm">
                      {m.name}
                      <Show when={m.id === currentModelId()}>
                        <span class="badge">{t('models.current')}</span>
                      </Show>
                    </div>
                    <div class="mono" style={{ 'margin-top': '2px' }}>
                      {m.model}
                    </div>
                  </td>
                  <td class="mono">{m.url}</td>
                  <td class="mono">{m.key}</td>
                  <td>
                    <div class="acts">
                      <Show when={m.id !== currentModelId()}>
                        <button class="iconbtn" title={t('models.setCurrent')} onClick={() => void setCurrent(m.id)}>
                          <Check />
                        </button>
                      </Show>
                      <button
                        class="iconbtn"
                        title={t('models.test')}
                        disabled={testingId() === m.id}
                        onClick={() => void test(m.id)}
                      >
                        <Show when={testingId() === m.id} fallback={<Plug />}>
                          <Hourglass />
                        </Show>
                      </button>
                      <button class="iconbtn" title={t('common.edit')} onClick={() => edit(m.id)}>
                        <Pencil />
                      </button>
                      <button class="iconbtn del" title={t('models.remove')} onClick={() => void remove(m.id)}>
                        <Trash />
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>

      <Show when={modelFormOpen()}>
        <ModelFormModal />
      </Show>
    </div>
  )
}
