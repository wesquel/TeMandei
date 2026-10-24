import * as React from 'react';

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export interface IconProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Nome do Material Symbols Outlined, ex. "dashboard". */
  name: string;
  /** Tamanho em px. Padrão 20. */
  size?: number;
  /** Versão preenchida. */
  fill?: boolean;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  /** Ícone à esquerda (Material Symbols). Sem children = botão só de ícone (exige aria-label). */
  icon?: string;
  iconRight?: string;
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  /** true marca inválido; string também mostra a mensagem. */
  error?: boolean | string;
  icon?: string;
}

export interface BadgeProps {
  tone?: Tone;
  dot?: boolean;
  children?: React.ReactNode;
}

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Remove o padding do corpo (tabelas). */
  flush?: boolean;
}

export interface StatCardProps {
  label: React.ReactNode;
  /** Valor já formatado, ex. "R$ 128.430". */
  value: React.ReactNode;
  icon?: string;
  /** Variação em %. O sinal define a direção. */
  delta?: number | string;
  trend?: 'up' | 'down';
  /** Força a cor da variação (ex. churn caindo = success). */
  tone?: 'success' | 'danger';
  caption?: React.ReactNode;
  spark?: number[];
  sparkColor?: string;
}

export interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  color?: string;
}

export interface DataTableColumn<R = any> {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'right';
  mono?: boolean;
  render?: (row: R) => React.ReactNode;
}

export interface DataTableProps<R = any> {
  columns: DataTableColumn<R>[];
  rows: R[];
}

export interface TabsProps {
  items: { value: string; label: React.ReactNode }[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  'aria-label'?: string;
}

export interface AlertProps {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: React.ReactNode;
  children?: React.ReactNode;
}

export interface NavItemProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  icon?: string;
  active?: boolean;
  count?: number | string;
}

export interface ProgressBarProps {
  value: number;
  max?: number;
  label?: React.ReactNode;
  valueText?: React.ReactNode;
  tone?: 'success' | 'warning' | 'danger';
  showValue?: boolean;
}

export declare const Button: React.FC<ButtonProps>;
export declare const Input: React.FC<InputProps>;
export declare const Badge: React.FC<BadgeProps>;
export declare const Card: React.FC<CardProps>;
export declare const StatCard: React.FC<StatCardProps>;
export declare const Sparkline: React.FC<SparklineProps>;
export declare const DataTable: React.FC<DataTableProps>;
export declare const Tabs: React.FC<TabsProps>;
export declare const Alert: React.FC<AlertProps>;
export declare const NavItem: React.FC<NavItemProps>;
export declare const ProgressBar: React.FC<ProgressBarProps>;
export declare const Icon: React.FC<IconProps>;
