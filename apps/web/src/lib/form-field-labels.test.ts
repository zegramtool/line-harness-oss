import { describe, expect, test } from 'vitest'
import { FORM_FIELD_LABELS, resolveFormFieldLabel } from './form-field-labels'

describe('resolveFormFieldLabel', () => {
  test('target_area / target_areas は対象箇所', () => {
    expect(resolveFormFieldLabel('target_area')).toBe('対象箇所')
    expect(resolveFormFieldLabel('target_areas')).toBe('対象箇所')
    expect(FORM_FIELD_LABELS.target_area_detail).toBe('対象箇所（詳細）')
  })

  test('request_detail / request_preference はご要望', () => {
    expect(resolveFormFieldLabel('request_detail')).toBe('ご要望')
    expect(resolveFormFieldLabel('request_preference')).toBe('ご要望')
  })

  test('forms.fields のラベルがあればそれを優先', () => {
    expect(
      resolveFormFieldLabel('request_detail', { request_detail: 'ご要望の詳細' }),
    ).toBe('ご要望の詳細')
  })

  test('未知キーはそのまま', () => {
    expect(resolveFormFieldLabel('unknown_custom_field')).toBe('unknown_custom_field')
  })

  test('クロス・壁紙分岐および追加サイズ項目の日本語ラベルが解決される', () => {
    expect(resolveFormFieldLabel('wallpaper_finish_preference')).toBe('壁紙のご希望の仕上がり・ご予算')
    expect(resolveFormFieldLabel('wallpaper_model_known')).toBe('壁紙のメーカー・品番')
    expect(resolveFormFieldLabel('wallpaper_model_number')).toBe('壁紙のメーカー・品番（詳細）')
    expect(resolveFormFieldLabel('wallpaper_spare_available')).toBe('予備の壁紙（キープクロス）')
    expect(resolveFormFieldLabel('wallpaper_source_sliding_door')).toBe('採取候補① 引き戸の裏にある壁')
    expect(resolveFormFieldLabel('wallpaper_source_closet_ceiling')).toBe('採取候補② 物入れの天井')
    expect(resolveFormFieldLabel('wallpaper_source_toilet_wall')).toBe('採取候補③ トイレなどの壁・天井')
    expect(resolveFormFieldLabel('wallpaper_damage_size')).toBe('傷の大きさ')
    expect(resolveFormFieldLabel('wallpaper_wall_width')).toBe('大体の壁の幅')
    expect(resolveFormFieldLabel('wallpaper_ceiling_height')).toBe('天井までの高さ')
  })
})
