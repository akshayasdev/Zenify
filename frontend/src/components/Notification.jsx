import "../styles/notification.css";

const Notification = ({ message, onClose }) => {
  if (!message) return null;

  return (
    <div className="notification-toast">
      {message}
    </div>
  );
};

export default Notification;
