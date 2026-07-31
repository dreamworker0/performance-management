import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import SEOHead from '../../components/common/SEOHead';

it('OG와 Twitter가 1200×630 공유 이미지를 사용한다', async () => {
  render(
    <HelmetProvider>
      <SEOHead title="테스트" description="설명" path="/test" />
    </HelmetProvider>,
  );

  await waitFor(() => {
    expect(document.head.querySelector('meta[property="og:image"]'))
      .toHaveAttribute('content', 'https://performance-management-e52ed.web.app/og-image.png');
  });
  expect(document.head.querySelector('meta[property="og:image:width"]'))
    .toHaveAttribute('content', '1200');
  expect(document.head.querySelector('meta[property="og:image:height"]'))
    .toHaveAttribute('content', '630');
  expect(document.head.querySelector('meta[name="twitter:card"]'))
    .toHaveAttribute('content', 'summary_large_image');
  expect(document.head.querySelector('meta[name="twitter:image:alt"]'))
    .toHaveAttribute('content');
});
