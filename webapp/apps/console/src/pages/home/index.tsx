import { Card, Space, Switch, Typography } from 'antd';
import { useTheme } from '../../app/theme';
import { MIGRATED_ROUTES } from '../../app/migrated-routes';
import { getToken } from '../../app/auth';
import { t } from '../../shared/i18n';
import styles from './home.module.css';

// 空壳示例页（P0/P1 分流验证用）：验证双主题、token 探测与路由清单可见性，不承载业务功能。
export default function HomePage() {
  const { theme, toggleTheme } = useTheme();
  const hasToken = getToken() !== null;

  return (
    <main className={styles.page}>
      <Card className={styles.card} variant="outlined">
        <Typography.Title level={3}>{t('home.heading')}</Typography.Title>
        <Typography.Paragraph type="secondary">{t('home.description')}</Typography.Paragraph>
        <Space direction="vertical" size="middle" className={styles.rows}>
          <Space>
            <span className={styles.label}>{t('home.theme.label')}</span>
            <span>{theme === 'light' ? t('home.theme.light') : t('home.theme.dark')}</span>
            <Switch checked={theme === 'dark'} onChange={toggleTheme} aria-label={t('home.theme.label')} />
          </Space>
          <Typography.Text type={hasToken ? undefined : 'warning'}>
            {hasToken ? t('home.token.present') : t('home.token.absent')}
          </Typography.Text>
          <Typography.Text type="secondary">
            {t('home.manifest.label')}：{MIGRATED_ROUTES.join('、')}
          </Typography.Text>
          <a href="/webapp/">{t('home.legacy.link')}</a>
        </Space>
      </Card>
    </main>
  );
}
