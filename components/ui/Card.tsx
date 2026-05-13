import React from 'react';

type CardVariant = 'default' | 'gradient-blue' | 'gradient-emerald' | 'gradient-amber' | 'gradient-purple' | 'gradient-rose';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  header?: React.ReactNode;
  title?: string;
  footer?: React.ReactNode;
  onClick?: () => void;
  variant?: CardVariant;
}

const paddingClasses = {
  none: '',
  sm: 'p-5',
  md: 'p-6',
  lg: 'p-8',
};

const variantClasses: Record<CardVariant, string> = {
  default: 'bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700',
  'gradient-blue': 'card-gradient-blue text-white border-0',
  'gradient-emerald': 'card-gradient-emerald text-white border-0',
  'gradient-amber': 'card-gradient-amber text-white border-0',
  'gradient-purple': 'card-gradient-purple text-white border-0',
  'gradient-rose': 'card-gradient-rose text-white border-0',
};

const Card: React.FC<CardProps> = ({
  children,
  className = '',
  hover = false,
  padding = 'md',
  header,
  title,
  footer,
  onClick,
  variant = 'default',
}) => {
  const resolvedHeader = header ?? (title ? <h3 className="font-semibold text-slate-800 dark:text-slate-100">{title}</h3> : undefined);
  const isGradient = variant !== 'default';
  const borderClass = isGradient ? 'border-white/20 dark:border-white/20' : 'border-slate-100 dark:border-slate-700';

  return (
    <div
      className={`
        min-w-0 rounded-xl shadow-soft transition-all duration-200
        ${variantClasses[variant]}
        ${hover ? 'hover-lift cursor-pointer' : ''}
        ${onClick ? 'cursor-pointer' : ''}
        ${className}
      `.trim()}
      onClick={onClick}
    >
      {resolvedHeader && (
        <div className={`px-6 py-4 border-b ${borderClass}`}>
          {resolvedHeader}
        </div>
      )}
      <div className={paddingClasses[padding]}>{children}</div>
      {footer && (
        <div className={`px-6 py-4 border-t ${borderClass}`}>
          {footer}
        </div>
      )}
    </div>
  );
};

export default Card;
