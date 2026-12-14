import { TestBed } from '@angular/core/testing';
import { SharePdf } from './share-pdf';

describe('SharePdf', () => {
  const share = vi.fn();
  const fetchPdf = vi.fn();

  function supportFileSharing(supported: boolean): void {
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: supported ? (data: ShareData) => Boolean(data.files?.length) : undefined,
    });
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  }

  async function render() {
    const fixture = TestBed.createComponent(SharePdf);
    fixture.componentRef.setInput('url', '/api/parts/p1/pdf?orientation=portrait');
    fixture.componentRef.setInput('fileName', 'Marche - Cor Fa 1 (vertical).pdf');
    fixture.componentRef.setInput('label', 'Partager le PDF vertical');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const click = async () => {
      element.querySelector('button')!.click();
      await vi.waitFor(() => expect(element.querySelector('[aria-busy=true]')).toBeNull());
      await fixture.whenStable();
    };
    return { element, click };
  }

  beforeEach(() => {
    supportFileSharing(true);
    share.mockReset().mockResolvedValue(undefined);
    fetchPdf
      .mockReset()
      .mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(['%PDF']) });
    vi.stubGlobal('fetch', fetchPdf);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    supportFileSharing(false);
  });

  it('n’apparaît pas là où le navigateur ne sait pas partager un fichier', async () => {
    supportFileSharing(false);
    const { element } = await render();
    expect(element.querySelector('button')).toBeNull();
  });

  it('confie le PDF lui-même, bien nommé, au menu de partage du système', async () => {
    const { element, click } = await render();
    const button = element.querySelector('button')!;
    expect(button.title).toBe('Partager le PDF vertical');
    expect(button.textContent?.trim()).toBe('Partager le PDF vertical');

    await click();

    expect(fetchPdf).toHaveBeenCalledWith('/api/parts/p1/pdf?orientation=portrait', {
      credentials: 'same-origin',
    });
    const [data] = share.mock.calls[0] as [ShareData];
    const [file] = data.files!;
    expect(file.name).toBe('Marche - Cor Fa 1 (vertical).pdf');
    expect(file.type).toBe('application/pdf');
    expect(data.title).toBe('Marche - Cor Fa 1 (vertical)');
    expect(element.querySelector('[role=status]')!.textContent?.trim()).toBe('');
  });

  it('charge le PDF dès que le pointeur arrive, une seule fois', async () => {
    const { element, click } = await render();
    element.querySelector('button')!.dispatchEvent(new Event('pointerenter'));
    element.querySelector('button')!.dispatchEvent(new Event('focus'));
    expect(fetchPdf).toHaveBeenCalledTimes(1);

    await click();
    expect(fetchPdf).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('ne dit rien quand le musicien referme le menu', async () => {
    share.mockRejectedValue(new DOMException('annulé', 'AbortError'));
    const { element, click } = await render();
    await click();
    expect(element.querySelector('[role=status]')!.textContent?.trim()).toBe('');
  });

  it('demande un second appui si le navigateur a jugé le partage trop tardif', async () => {
    share.mockRejectedValueOnce(new DOMException('trop tard', 'NotAllowedError'));
    const { element, click } = await render();

    await click();
    expect(element.querySelector('[role=status]')!.textContent).toContain(
      'touchez de nouveau le bouton',
    );

    await click();
    expect(share).toHaveBeenCalledTimes(2);
    expect(fetchPdf).toHaveBeenCalledTimes(1); // le PDF déjà chargé
    expect(element.querySelector('[role=status]')!.textContent?.trim()).toBe('');
  });

  it('propose le téléchargement si le PDF ne vient pas, et réessaie au prochain appui', async () => {
    fetchPdf.mockResolvedValueOnce({ ok: false, status: 503 });
    const { element, click } = await render();

    await click();
    expect(share).not.toHaveBeenCalled();
    expect(element.querySelector('[role=status]')!.textContent).toContain(
      'téléchargez le PDF, puis envoyez-le',
    );

    await click();
    expect(fetchPdf).toHaveBeenCalledTimes(2);
    expect(share).toHaveBeenCalledTimes(1);
  });
});
