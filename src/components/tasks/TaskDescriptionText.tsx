interface TaskDescriptionTextProps {
  description: string;
  className?: string;
}

const PROJECT_FOLDER_PATH = /^\/projects\/[a-f0-9-]+\?(?:workspace=[a-f0-9-]+&)?folder=[a-f0-9-]+$/i;

export default function TaskDescriptionText({ description, className }: TaskDescriptionTextProps) {
  const parts = description.split(/(\/projects\/[a-f0-9-]+\?(?:workspace=[a-f0-9-]+&)?folder=[a-f0-9-]+)/gi);
  return (
    <p className={className}>
      {parts.map((part, index) => PROJECT_FOLDER_PATH.test(part)
        ? <a key={`${index}-${part}`} href={part} className="text-primary-text underline underline-offset-2">Open project folder</a>
        : part)}
    </p>
  );
}
